// Docker sandbox broker (DESIGN §7.2, M2). One short-lived container per tool
// call: no network, read-only root filesystem, non-root user, no capabilities,
// no-new-privileges, CPU/memory/pids/nofile limits, a single workspace mount and
// the read-only runner. No host environment variables are passed in.
//
// Liveness: the container's stdin stays open for the whole call. If the kernel
// process dies, the pipe closes and the runner kills its work and exits. On
// abort (cancel, kill, timeout) the broker also `docker kill`s the container.
import { spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";

/** After docker kill, how long to wait for the client to close before dropping it. */
export const HARD_DEADLINE_MS = 20_000;

export type SandboxConfig = {
  backend: "docker";
  /** Image reference, ideally pinned by id/digest. Never pulled: --pull never. */
  image: string;
  memoryMb?: number;
  cpus?: number;
  pids?: number;
  timeoutMs?: number;
  /** Container start-up allowance before the runner reports ready (separate from timeoutMs). */
  startupTimeoutMs?: number;
  maxOutputBytes?: number;
  maxLogBytes?: number;
  testCommand?: string[];
};

export type SandboxRequest =
  | { op: "read"; path: string }
  | { op: "write"; path: string; content: string }
  | { op: "list"; path?: string }
  | { op: "test"; cmd: string[]; timeoutMs: number; maxLogBytes: number };

export type SandboxReply = { ok: true; value: any } | { ok: false; code: string; message: string };

export const RUNNER_DIR = resolve(import.meta.dirname, "../../sandbox");

export class DockerSandbox {
  readonly cfg: Required<Omit<SandboxConfig, "backend">> & { backend: "docker" };

  constructor(cfg: SandboxConfig) {
    this.cfg = {
      memoryMb: 512, cpus: 1, pids: 128, timeoutMs: 60_000, startupTimeoutMs: 60_000, maxOutputBytes: 512 * 1024, maxLogBytes: 64 * 1024,
      testCommand: ["node", "--test", "--test-reporter=tap"],
      ...cfg,
    };
  }

  /** True when the docker CLI and daemon answer and the image exists locally. */
  static available(image: string): boolean {
    const r = spawnSync("docker", ["image", "inspect", "--format", "{{.Id}}", image], { encoding: "utf8", timeout: 15_000 });
    return r.status === 0;
  }

  args(name: string, labels: Record<string, string>, mount: { dir: string; readOnly: boolean }): string[] {
    const c = this.cfg;
    return [
      "run", "--rm", "-i", "--init", "--pull", "never", "--name", name,
      ...Object.entries(labels).flatMap(([k, v]) => ["--label", `${k}=${v}`]),
      "--network", "none",
      "--read-only", "--tmpfs", "/tmp:rw,nosuid,nodev,size=64m,mode=1777",
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
      "--user", "1000:1000",
      "--memory", `${c.memoryMb}m`, "--memory-swap", `${c.memoryMb}m`, "--cpus", String(c.cpus),
      "--pids-limit", String(c.pids), "--ulimit", "nofile=256:256",
      "-e", "HOME=/tmp",
      "-v", `${mount.dir}:/ws:${mount.readOnly ? "ro" : "rw"}`,
      "-v", `${RUNNER_DIR}:/ak:ro`,
      "-w", "/ws",
      c.image, "node", "/ak/runner.mjs",
    ];
  }

  run(
    req: SandboxRequest,
    opts: { name: string; labels: Record<string, string>; mount: { dir: string; readOnly: boolean }; signal: AbortSignal },
  ): Promise<SandboxReply> {
    const c = this.cfg;
    return new Promise((resolveP) => {
      let out = "";
      let err = "";
      let done = false;
      let ready = false;
      let timer: NodeJS.Timeout;
      let exited = false;
      const finish = (r: SandboxReply) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        opts.signal.removeEventListener("abort", onAbort);
        try { proc.stdin.end(); } catch { /* closed */ }
        // A reply is not the end of the worker: resolve only once the container
        // process has gone, so no worker can outlive the call (or the run).
        // Grace for a clean exit, then docker kill; never resolve earlier.
        if (exited) return resolveP(r);
        const grace = setTimeout(kill, 10_000);
        proc.once("close", () => { clearTimeout(grace); resolveP(r); });
      };
      const proc = spawn("docker", this.args(opts.name, opts.labels, opts.mount), { stdio: ["pipe", "pipe", "pipe"] });
      // docker kill, then a hard deadline on the docker client itself: if the
      // daemon is wedged (container stuck in Created, kill never delivers an exit
      // event) the client never closes and the call would hang forever. SIGKILL
      // on the client fires "close"; the container keeps its run label, so the
      // run-end reaper (killRun) still targets it. See docs/failures/2026-12-11-docker-wedge.md.
      let hard: NodeJS.Timeout | undefined;
      const kill = () => {
        spawnSync("docker", ["kill", opts.name], { timeout: 15_000 });
        hard ??= setTimeout(() => { if (!exited) { process.stderr.write(`sandbox: ${opts.name} did not exit after docker kill; dropping the client (daemon wedged?)\n`); proc.kill("SIGKILL"); } }, HARD_DEADLINE_MS);
        hard.unref();
      };
      const onAbort = () => { kill(); finish({ ok: false, code: "CANCELLED", message: "worker stopped: agent cancelled" }); };
      // Two clocks: start-up (until the runner says ready), then the tool's own limit.
      // Both end in docker kill; neither is ever extended by the worker.
      timer = setTimeout(() => {
        kill();
        finish({ ok: false, code: "UNAVAILABLE", message: `worker did not start within ${c.startupTimeoutMs} ms and was killed` });
      }, c.startupTimeoutMs);
      const startExecutionClock = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          kill();
          finish({ ok: false, code: "UNAVAILABLE", message: `worker exceeded ${c.timeoutMs + 5000} ms and was killed` });
        }, c.timeoutMs + 5000);
      };
      if (opts.signal.aborted) return onAbort();
      opts.signal.addEventListener("abort", onAbort);
      proc.on("error", (e) => finish({ ok: false, code: "UNAVAILABLE", message: `isolation backend unavailable: ${e.message}` }));
      proc.stdout.on("data", (d: Buffer) => {
        if (out.length < c.maxOutputBytes) out += d.toString("utf8");
        for (;;) {
          const nl = out.indexOf("\n");
          if (nl < 0) return;
          const line = out.slice(0, nl);
          out = out.slice(nl + 1);
          let msg: unknown;
          try { msg = JSON.parse(line); } catch { return finish({ ok: false, code: "UNAVAILABLE", message: "malformed worker reply" }); }
          if (!ready) {
            if ((msg as { ready?: unknown })?.ready !== true) return finish({ ok: false, code: "UNAVAILABLE", message: "worker did not report ready" });
            ready = true;
            startExecutionClock();
            continue;
          }
          return finish(msg as SandboxReply);
        }
      });
      proc.stderr.on("data", (d: Buffer) => { if (err.length < 4096) err += d.toString("utf8"); });
      proc.on("close", (code) => { exited = true; finish({ ok: false, code: "UNAVAILABLE", message: `worker exited ${code} without a reply ${err.slice(0, 300)}`.trim() }); });
      proc.stdin.write(JSON.stringify(req) + "\n");
    });
  }

  /** Kill every container still labelled with this run (recovery, cancel). */
  static killRun(runId: string): number {
    const ls = spawnSync("docker", ["ps", "-q", "--filter", `label=goalkernel.run=${runId}`], { encoding: "utf8", timeout: 15_000 });
    const ids = (ls.stdout ?? "").split("\n").filter(Boolean);
    if (ids.length) spawnSync("docker", ["kill", ...ids], { timeout: 30_000 });
    return ids.length;
  }

  static listRun(runId: string): string[] {
    const ls = spawnSync("docker", ["ps", "-q", "--filter", `label=goalkernel.run=${runId}`], { encoding: "utf8", timeout: 15_000 });
    return (ls.stdout ?? "").split("\n").filter(Boolean);
  }
}
