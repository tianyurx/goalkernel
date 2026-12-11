// game.check: run the COMMON-contract self-check on a workspace file inside the
// verified Linux browser container (no network, read-only root, non-root,
// capabilities dropped). Async with abort → docker kill, labelled for recovery.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { HARD_DEADLINE_MS } from "./sandbox.ts";
import { BROWSER_SLOTS, acquire, release } from "./slots.ts";

export type BrowserCheckConfig = { image: string; bundleDir: string; timeoutMs?: number; quick?: boolean };

export const DEFAULT_BROWSER_IMAGE = "mcr.microsoft.com/playwright@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579";
export const DEFAULT_BUNDLE = resolve(import.meta.dirname, "../../.goalkernel/harness-bundle");

export type CheckResult = { passed: number; total: number; failures: { engine: string; check: string; detail: string }[]; seconds: number };

/**
 * Run the harness on `file`. Without `taskFile`: the COMMON-contract self-check.
 * With `taskFile` (a task module the agent wrote in its workspace): that module's
 * cases plus the common checks it enables — the agent's own tests of the brief.
 */
export async function browserCheck(cfg: BrowserCheckConfig, file: string, labels: Record<string, string>, signal: AbortSignal, taskFile?: string): Promise<CheckResult> {
  const slot = await acquire("browser", BROWSER_SLOTS, signal);
  try {
    return await browserCheckUnlocked(cfg, file, labels, signal, taskFile);
  } finally {
    release(slot);
  }
}

function browserCheckUnlocked(cfg: BrowserCheckConfig, file: string, labels: Record<string, string>, signal: AbortSignal, taskFile?: string): Promise<CheckResult> {
  if (!existsSync(join(cfg.bundleDir, "harness/selfcheck-task.mjs"))) throw new Error("browser harness bundle missing; run benchmark/minigames/container.mjs bundle()");
  const stage = mkdtempSync(join(tmpdir(), "ak-gc-"));
  const out = join(stage, "out");
  const cand = join(stage, "c");
  mkdirSync(out); mkdirSync(cand);
  cpSync(file, join(cand, "game.html"), { dereference: true });
  if (taskFile) cpSync(taskFile, join(cand, "task.mjs"), { dereference: true });
  const name = `ak-gc-${Math.random().toString(36).slice(2, 10)}`;
  const args = [
    "run", "--rm", "-i", "--init", "--pull", "never", "--name", name,
    ...Object.entries(labels).flatMap(([k, v]) => ["--label", `${k}=${v}`]),
    "--network", "none", "--read-only", "--tmpfs", "/tmp:rw,nosuid,nodev,size=512m,mode=1777", "--shm-size", "512m",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "1001:1001",
    "--memory", "1536m", "--memory-swap", "1536m", "--cpus", "1.5", "--pids-limit", "512", "--ulimit", "nofile=4096:4096",
    "-e", "HOME=/tmp", "-e", "PLAYWRIGHT_BROWSERS_PATH=/ms-playwright",
    "-v", `${cfg.bundleDir}:/b:ro`, "-v", `${cand}:/c:ro`, "-v", `${out}:/out:rw`, "-w", "/tmp",
    cfg.image, "node", "/b/harness/harness.mjs", "--task", taskFile ? "/c/task.mjs" : "/b/harness/selfcheck-task.mjs", "--candidate", "/c/game.html", "--out", "/out",
    ...(cfg.quick ? ["--quick"] : []),
  ];
  const t0 = Date.now();
  return new Promise((resolveP, reject) => {
    const proc = spawn("docker", args, { stdio: ["pipe", "ignore", "pipe"] });
    let err = "";
    let closed = false;
    let hard: NodeJS.Timeout | undefined;
    // Hard deadline on the docker client as in sandbox.ts: a wedged daemon must
    // not hold the browser slot forever.
    const kill = () => {
      spawnSync("docker", ["kill", name], { timeout: 15_000 });
      hard ??= setTimeout(() => { if (!closed) { process.stderr.write(`browser-check: ${name} did not exit after docker kill; dropping the client\n`); proc.kill("SIGKILL"); } }, HARD_DEADLINE_MS);
      hard.unref();
    };
    const timer = setTimeout(() => { kill(); }, cfg.timeoutMs ?? 180_000);
    const onAbort = () => kill();
    signal.addEventListener("abort", onAbort);
    proc.stderr.on("data", (d: Buffer) => { if (err.length < 2000) err += d.toString(); });
    proc.on("close", () => {
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      try {
        const r = JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as { passed: number; total: number; results: { engine: string; description: string; ok: boolean; detail?: string }[] };
        resolveP({
          passed: r.passed, total: r.total, seconds: (Date.now() - t0) / 1000,
          failures: r.results.filter((x) => !x.ok).map((x) => ({ engine: x.engine, check: x.description, detail: (x.detail ?? "").slice(0, 300) })),
        });
      } catch {
        reject(new Error(signal.aborted ? "check cancelled" : `browser check produced no report ${err.slice(-300)}`));
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    });
  });
}
