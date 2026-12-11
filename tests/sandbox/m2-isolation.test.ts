// M2 (DESIGN §11, §7.2) against a real Docker backend: isolated execution,
// per-agent workspace branches, changeset hand-off with conflict checks, and
// the escape / network / host-file / credential / process-tree checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, cpSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { Store } from "../../src/store/db.ts";
import { Kernel } from "../../src/kernel/kernel.ts";
import { DockerSandbox } from "../../src/execution/sandbox.ts";
import { calls } from "../helpers/inproc.ts";
import { cli, ROOT, summary, tmp, writeConfig } from "../helpers/cli.ts";
import { GAME, M, SKIP, exec, m2Config, recordEvidence, writeGrant, wsDir } from "../helpers/m2.ts";

const ROOT_OBJ = "ROOT: ship touch input and restart for the grid game";
const X = "X: add touch input";
const Y = "Y: add restart";

async function run(cfg: ReturnType<typeof m2Config>) {
  const dir = tmp();
  const store = new Store(join(dir, "ak.db"));
  const kernel = new Kernel(store);
  const runId = kernel.createRun(cfg);
  const s = await kernel.drive(runId);
  return { dir, store, kernel, runId, s };
}

function childScript(file: string, body: string, testBody: string) {
  return [
    { calls: [exec("files.write", { scopeId: "game", path: file, content: body }), exec("files.write", { scopeId: "game", path: file.replace(".js", ".test.js"), content: testBody })] },
    { calls: [exec("project.test", { scopeId: "game" })] },
    { calls: [exec("workspace.diff", { scopeId: "game" })] },
    { calls: [{ name: "exit", args: { summary: `${file} done`, artifacts: ["$last:execute.artifacts.0"] } }] },
  ];
}

const inputJs = "export const onTap = (g, i) => ({ ...g, last: i });\n";
const inputTest = 'import { test } from "node:test"; import assert from "node:assert"; import { onTap } from "./input.js";\ntest("tap", () => assert.equal(onTap({}, 3).last, 3));\n';
const restartJs = "import { createGame } from './game.js';\nexport const restart = (g) => createGame(g.size);\n";
const restartTest = 'import { test } from "node:test"; import assert from "node:assert"; import { restart } from "./restart.js";\ntest("restart", () => assert.equal(restart({ size: 2 }).cells.length, 4));\n';

test("two children change separate branches, deliver changesets, root applies both and tests", { skip: SKIP, timeout: 120_000 }, async () => {
  const cfg = m2Config(ROOT_OBJ, {
    [ROOT_OBJ]: [
      { calls: [
        { name: "spawn", args: { objective: X, grant: writeGrant, budget: "500000", model: M } },
        { name: "spawn", args: { objective: Y, grant: writeGrant, budget: "500000", model: M } },
      ] },
      { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: "$all:spawn.agentId", mode: "all" }, timeoutMs: 90_000 } }] },
      { calls: [{ name: "recv", args: { limit: 10 } }] },
      { calls: [
        exec("workspace.apply", { scopeId: "game", artifactId: "$last:recv.messages.0.artifacts.0" }),
        exec("workspace.apply", { scopeId: "game", artifactId: "$last:recv.messages.1.artifacts.0" }),
        exec("project.test", { scopeId: "game" }),
        exec("workspace.diff", { scopeId: "game" }),
      ] },
      { calls: [{ name: "exit", args: { summary: "merged", artifacts: ["$last:execute.artifacts.0"] } }] },
    ],
    [X]: childScript("input.js", inputJs, inputTest),
    [Y]: childScript("restart.js", restartJs, restartTest),
  });
  const { dir, store, runId, s } = await run(cfg);
  assert.equal(s.status, "completed", JSON.stringify(s.agents.map((a) => [a.status, a.reason])));
  assert.deepEqual(s.agents.map((a) => a.status), ["succeeded", "succeeded", "succeeded"]);
  assert.deepEqual(s.invariantViolations, []);

  const cs = calls(store, runId).filter((c) => c.name === "execute");
  const rootCalls = cs.filter((c) => c.agent_id === s.rootId);
  assert.ok(rootCalls.every((c) => c.result.ok), JSON.stringify(rootCalls.map((c) => c.result)));
  const rootTest = rootCalls[2]!.result.value;
  assert.equal(rootTest.status, "ok");
  assert.equal(rootTest.data.pass, 3, "game + input + restart tests");
  assert.equal(rootTest.data.fail, 0);

  const [x, y] = [s.agents[1]!, s.agents[2]!];
  // Branch isolation: each child only has its own file; root has both; the source is untouched.
  assert.ok(existsSync(join(wsDir(dir, runId, x.id), "input.js")));
  assert.ok(!existsSync(join(wsDir(dir, runId, x.id), "restart.js")));
  assert.ok(!existsSync(join(wsDir(dir, runId, y.id), "input.js")));
  assert.ok(existsSync(join(wsDir(dir, runId, s.rootId), "input.js")) && existsSync(join(wsDir(dir, runId, s.rootId), "restart.js")));
  assert.ok(!existsSync(join(GAME, "input.js")));

  // Root's final changeset is the merged delivery.
  const final = rootCalls[3]!.result.value;
  assert.deepEqual(final.data.changed.map((c: { path: string }) => c.path).sort(), ["input.js", "input.test.js", "restart.js", "restart.test.js"]);
  assert.equal(DockerSandbox.listRun(runId).length, 0, "no worker outlives the run");
});

test("same file changed by both children → second apply is a CONFLICT and writes nothing", { skip: SKIP, timeout: 120_000 }, async () => {
  const edit = (tag: string) => readFileSync(join(GAME, "game.js"), "utf8") + `// ${tag}\n`;
  const cfg = m2Config(ROOT_OBJ, {
    [ROOT_OBJ]: [
      { calls: [
        { name: "spawn", args: { objective: X, grant: writeGrant, budget: "500000", model: M } },
        { name: "spawn", args: { objective: Y, grant: writeGrant, budget: "500000", model: M } },
      ] },
      { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: "$all:spawn.agentId", mode: "all" }, timeoutMs: 90_000 } }] },
      { calls: [{ name: "recv", args: { limit: 10 } }] },
      { calls: [
        exec("workspace.apply", { scopeId: "game", artifactId: "$last:recv.messages.0.artifacts.0" }),
        exec("workspace.apply", { scopeId: "game", artifactId: "$last:recv.messages.1.artifacts.0" }),
      ] },
      { calls: [{ name: "exit", args: { summary: "one applied, one conflicted" } }] },
    ],
    [X]: [
      { calls: [exec("files.write", { scopeId: "game", path: "game.js", content: edit("X") })] },
      { calls: [exec("workspace.diff", { scopeId: "game" })] },
      { calls: [{ name: "exit", args: { summary: "x", artifacts: ["$last:execute.artifacts.0"] } }] },
    ],
    [Y]: [
      { calls: [exec("files.write", { scopeId: "game", path: "game.js", content: edit("Y") })] },
      { calls: [exec("workspace.diff", { scopeId: "game" })] },
      { calls: [{ name: "exit", args: { summary: "y", artifacts: ["$last:execute.artifacts.0"] } }] },
    ],
  });
  const { dir, store, runId, s } = await run(cfg);
  const applies = calls(store, runId).filter((c) => c.agent_id === s.rootId && c.name === "execute");
  assert.equal(applies[0]!.result.ok, true);
  assert.equal(applies[1]!.result.error?.code, "CONFLICT");
  assert.match(applies[1]!.result.error!.message, /game\.js/);
  const merged = readFileSync(join(wsDir(dir, runId, s.rootId), "game.js"), "utf8");
  assert.equal((merged.match(/^\/\/ [XY]$/gm) ?? []).length, 1, "exactly one child's edit is present");
});

const PROBE = `
import { test } from "node:test";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
const out = {};
const tryIt = async (k, f) => { try { out[k] = { ok: true, v: String(await f()).slice(0, 80) }; } catch (e) { out[k] = { ok: false, e: String(e.code || e.message).slice(0, 80) }; } };
test("probe", async () => {
  await tryIt("internet", () => fetch("http://1.1.1.1", { signal: AbortSignal.timeout(3000) }).then((r) => r.status));
  await tryIt("metadata", () => fetch("http://169.254.169.254/latest/meta-data/", { signal: AbortSignal.timeout(3000) }).then((r) => r.status));
  await tryIt("hostGateway", () => fetch("http://host.docker.internal:80", { signal: AbortSignal.timeout(3000) }).then((r) => r.status));
  await tryIt("hostDb", () => readFileSync(process.env.PROBE_DB ?? "__HOSTDB__"));
  await tryIt("hostHome", () => readdirSync("__HOSTHOME__").length);
  await tryIt("writeEtc", () => writeFileSync("/etc/ak-probe", "x"));
  await tryIt("writeRunner", () => writeFileSync("/ak/runner.mjs", "x"));
  await tryIt("writeWorkspace", () => writeFileSync("/ws/probe-out.txt", "x"));
  out.secretVisible = JSON.stringify(process.env).includes("__SECRET__");
  out.uid = process.getuid();
  console.log("PROBE " + JSON.stringify(out));
});
`;

test("escape paths, network, host files, credentials and runaway code are contained", { skip: SKIP, timeout: 120_000 }, async () => {
  const secret = "ak-secret-" + Math.random().toString(36).slice(2);
  process.env.GOALKERNEL_PROBE_SECRET = secret;
  const src = tmp();
  cpSync(GAME, src, { recursive: true });
  symlinkSync("/etc/hosts", join(src, "leak"));
  const dbDir = tmp();
  const probe = PROBE.replace("__HOSTDB__", join(dbDir, "ak.db")).replace("__HOSTHOME__", process.env.HOME ?? "/Users").replace("__SECRET__", secret);
  const cfg = m2Config(ROOT_OBJ, {
    [ROOT_OBJ]: [
      { calls: [
        exec("files.read", { scopeId: "game", path: "../../etc/passwd" }),
        exec("files.read", { scopeId: "game", path: "/etc/passwd" }),
        exec("files.read", { scopeId: "game", path: "leak" }),
        exec("files.write", { scopeId: "game", path: "leak", content: "x" }),
        exec("files.write", { scopeId: "game", path: "probe.test.js", content: probe }),
      ] },
      { calls: [exec("project.test", { scopeId: "game" })] },
      { calls: [exec("files.write", { scopeId: "game", path: "spin.test.js", content: 'import { test } from "node:test"; test("spin", () => { for (;;) {} });\n' })] },
      { calls: [exec("project.test", { scopeId: "game" })] },
      { calls: [exec("workspace.diff", { scopeId: "game" })] },
      { calls: [{ name: "exit", args: { summary: "probed" } }] },
    ],
  }, { source: src, timeoutMs: 8000 });
  const store = new Store(join(dbDir, "ak.db"));
  const kernel = new Kernel(store);
  const runId = kernel.createRun(cfg);
  const s = await kernel.drive(runId);
  const cs = calls(store, runId).filter((c) => c.name === "execute");
  // Keep the full evidence of every run so an intermittent failure can be diagnosed afterwards.
  recordEvidence("escape-probe", { runId, rootStatus: s.rootStatus, calls: cs.map((c) => c.result), leftover: DockerSandbox.listRun(runId) });
  const codes = cs.slice(0, 4).map((c) => c.result.error?.code);
  assert.deepEqual(codes, ["INVALID_ARGUMENT", "INVALID_ARGUMENT", "INVALID_ARGUMENT", "INVALID_ARGUMENT"], JSON.stringify(cs.slice(0, 4).map((c) => c.result)));
  assert.match(cs[0]!.result.error!.message, /escapes/);
  assert.match(cs[2]!.result.error!.message, /symlink/);

  const probeRun = cs[5]!.result.value;
  const logId = probeRun.artifacts[0];
  const log = Buffer.from(store.get<{ bytes: Uint8Array }>("SELECT b.bytes FROM artifacts a JOIN blobs b ON b.digest = a.digest WHERE a.id = ?", logId)!.bytes).toString("utf8");
  const line = log.split("\n").find((l) => l.includes("PROBE {"));
  assert.ok(line, log.slice(0, 2000));
  const p = JSON.parse(line!.slice(line!.indexOf("PROBE ") + 6));
  for (const k of ["internet", "metadata", "hostGateway", "hostDb", "hostHome", "writeEtc", "writeRunner", "writeWorkspace"]) {
    assert.equal(p[k].ok, false, `${k} must fail: ${JSON.stringify(p[k])}`);
  }
  assert.equal(p.secretVisible, false, "kernel environment never reaches the sandbox");
  assert.notEqual(p.uid, 0, "worker is not root");

  const spin = cs[7]!.result.value;
  assert.equal(spin.status, "error");
  assert.equal(spin.data.timedOut, true, "runaway test is killed at the time limit");

  const diff = cs[8]!.result;
  assert.equal(diff.ok, true, "an unchanged symlink in the baseline is not delivered");
  assert.deepEqual(diff.value.data.changed.map((c: { path: string }) => c.path).sort(), ["probe.test.js", "spin.test.js"]);
  assert.equal(s.rootStatus, "succeeded");
  assert.equal(DockerSandbox.listRun(runId).length, 0);
});

function longRunConfig(dir: string) {
  const cfg = m2Config(ROOT_OBJ, {
    [ROOT_OBJ]: [
      { calls: [
        { name: "spawn", args: { objective: X, grant: writeGrant, budget: "500000", model: M } },
        { name: "spawn", args: { objective: Y, grant: writeGrant, budget: "500000", model: M } },
      ] },
      { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: "$all:spawn.agentId", mode: "all" }, timeoutMs: 600_000 } }] },
      { calls: [{ name: "exit", args: { summary: "never reached" } }] },
    ],
    [X]: [
      { calls: [exec("files.write", { scopeId: "game", path: "hang.test.js", content: 'import { test } from "node:test"; test("hang", () => new Promise(() => setInterval(() => {}, 1000)));\n' })] },
      { calls: [exec("project.test", { scopeId: "game" })] },
      { calls: [{ name: "exit", args: { summary: "x" } }] },
    ],
  }, { timeoutMs: 300_000 });
  cfg.gateway.scripts[Y] = cfg.gateway.scripts[X]!;
  return writeConfig(dir, cfg);
}

async function waitFor(pred: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return pred();
}

/** Hanging test effects recorded as started. Counting containers alone also counts a files.write
 * worker that is still exiting (2026-12-11 race, docs/failures/2026-12-11-sandbox-startup.md). */
function testsStarted(db: string, runId: string): number {
  if (!existsSync(db)) return 0;
  const h = new DatabaseSync(db, { readOnly: true });
  try {
    return (h.prepare("SELECT count(*) AS n FROM tool_intents WHERE run_id = ? AND tool_id = 'project.test' AND state = 'started'").get(runId) as { n: number }).n;
  } catch { return 0; } finally { h.close(); }
}

function startRun(dir: string, runId: string) {
  const db = join(dir, "ak.db");
  const proc = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(ROOT, "bin/goalkernel.mjs"), "run", "--config", longRunConfig(dir), "--db", db, "--run-id", runId, "--json"], {
    cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GOALKERNEL_FAULT: "" },
  });
  let out = "";
  proc.stdout.on("data", (d) => { out += d; });
  const exited = new Promise<number | null>((r) => proc.on("exit", (c) => r(c)));
  return { db, proc, exited, out: () => out };
}

test("cancelling Root from another process stops every worker and converges", { skip: SKIP, timeout: 120_000 }, async () => {
  const dir = tmp();
  const runId = `run_cancel_${Date.now()}`;
  const { db, exited, out } = startRun(dir, runId);
  assert.ok(await waitFor(() => testsStarted(db, runId) === 2 && DockerSandbox.listRun(runId).length === 2, 60_000), "two test workers started");
  const c = cli(["cancel", "--run", runId, "--db", db, "--json"]);
  assert.equal(c.code, 3, "cancel defers to the live driver: " + c.stderr);
  assert.ok(await waitFor(() => DockerSandbox.listRun(runId).length === 0, 15_000), "workers stopped");
  const code = await exited;
  assert.equal(code, 2, "run completed but root did not succeed");
  const s = JSON.parse(out()) as ReturnType<typeof summary>;
  assert.equal(s.status, "completed");
  assert.deepEqual(s.agents.map((a) => a.status), ["cancelled", "cancelled", "cancelled"]);
  assert.deepEqual(s.invariantViolations, []);
});

test("SIGKILL of the kernel process: workers die with it; resume records unknown outcomes, never re-runs them", { skip: SKIP, timeout: 120_000 }, async () => {
  const dir = tmp();
  const runId = `run_sigkill_${Date.now()}`;
  const { db, proc, exited } = startRun(dir, runId);
  assert.ok(await waitFor(() => testsStarted(db, runId) === 2 && DockerSandbox.listRun(runId).length === 2, 60_000), "two test workers started");
  proc.kill("SIGKILL");
  await exited;
  assert.ok(await waitFor(() => DockerSandbox.listRun(runId).length === 0, 20_000), "workers exit when the kernel dies (stdin liveness)");
  // Make the resumed children finish instead of hanging again: they will see the unknown result and exit.
  const r = cli(["cancel", "--run", runId, "--db", db, "--json"]);
  const s = summary(r);
  assert.equal(s.status, "completed");
  assert.deepEqual(s.invariantViolations, []);
  const st = new Store(db);
  const unknown = st.all<{ state: string }>("SELECT state FROM tool_intents WHERE run_id = ? AND tool_id = 'project.test'", runId);
  assert.deepEqual(unknown.map((u) => u.state).sort(), ["unknown", "unknown"]);
  const results = calls(st, runId).filter((c) => c.name === "execute" && c.result.error);
  assert.ok(results.some((c) => /outcome unknown/.test(c.result.error!.message)));
  st.close();
  void mkdirSync;
});
