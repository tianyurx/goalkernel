// §11.1 — the first end-to-end test, through the real CLI path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cli, summary, tmp, writeConfig } from "../helpers/cli.ts";
import { e2eConfig, OBJ } from "../fixtures/e2e.ts";
import { readRequestLog } from "../../src/model/fixture.ts";

function setup(variant: Parameters<typeof e2eConfig>[0]) {
  const dir = tmp();
  const log = join(dir, "requests.jsonl");
  const config = writeConfig(dir, e2eConfig(variant, log));
  return { dir, log, config, db: join(dir, "ak.db") };
}

/** Every proposed tool call has exactly one logical result, and exactly one projected tool message. */
function assertOneResultPerCall(dbPath: string, runId: string) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db.prepare("SELECT id, agent_id, call_id, state, result_json FROM syscalls WHERE run_id = ?").all(runId) as {
    id: string; agent_id: string; call_id: string; state: string; result_json: string | null;
  }[];
  assert.ok(rows.length > 0);
  for (const r of rows) {
    assert.equal(r.state, "done", `call ${r.id} not done`);
    assert.ok(r.result_json, `call ${r.id} has no result`);
    const n = db.prepare("SELECT count(*) AS n FROM context_entries WHERE agent_id = ? AND source = ?").get(r.agent_id, `syscall:${r.id}`) as { n: number };
    assert.equal(n.n, 1, `call ${r.id} projected ${n.n} times`);
  }
  db.close();
  return rows;
}

test("Root → A → B on one slot: delegation, wait/wake, budget return, 19.35 USD", () => {
  const { config, db, log } = setup("main");
  const r = cli(["run", "--config", config, "--db", db, "--slots", "1", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const s = summary(r);
  assert.equal(s.status, "completed");
  assert.deepEqual(s.invariantViolations, []);
  assert.equal(s.agents.length, 3);
  assert.ok(s.agents.every((a) => a.status === "succeeded"), JSON.stringify(s.agents.map((a) => a.status)));
  const [root, a, b] = s.agents;
  assert.equal(a!.parentId, root!.id);
  assert.equal(b!.parentId, a!.id);
  assert.deepEqual([root!.depth, a!.depth, b!.depth], [0, 1, 2]);
  assert.equal(a!.spent, "400000");
  assert.equal(b!.spent, "250000");
  assert.equal(s.treeSpend, "650000");
  assert.equal(s.rootAvailable, "19350000");
  assert.equal(s.rootAvailableUsd, "19.35");
  assert.ok(a!.accountClosed && b!.accountClosed);
  assert.deepEqual(s.heldReservations, []);

  // Each scripted step was requested from the provider exactly once.
  const reqs = readRequestLog(log);
  const per = (obj: string) => reqs.filter((x) => x.objective === obj).map((x) => x.step);
  assert.deepEqual(per(OBJ.root), [0, 1, 2, 3]);
  assert.deepEqual(per(OBJ.a), [0, 1, 2, 3]);
  assert.deepEqual(per(OBJ.b), [0, 1]);

  const rows = assertOneResultPerCall(db, s.runId);
  assert.ok(rows.every((x) => JSON.parse(x.result_json!).ok === true), "all calls succeed");

  // The artifact B produced travels B → A → Root.
  const handle = new DatabaseSync(db, { readOnly: true });
  const art = handle.prepare("SELECT id FROM artifacts WHERE run_id = ?").all(s.runId) as { id: string }[];
  assert.equal(art.length, 1);
  const holders = (handle.prepare("SELECT agent_id FROM artifact_access WHERE artifact_id = ?").all(art[0]!.id) as { agent_id: string }[]).map((x) => x.agent_id).sort();
  assert.deepEqual(holders, [root!.id, a!.id, b!.id].sort());
  const rootExit = handle.prepare("SELECT exit_artifacts FROM agents WHERE id = ?").get(root!.id) as { exit_artifacts: string };
  assert.deepEqual(JSON.parse(rootExit.exit_artifacts), [art[0]!.id]);
  handle.close();

  // The whole tree is inspectable through the CLI.
  const tree = cli(["inspect", "--run", s.runId, "--db", db]);
  assert.equal(tree.code, 0);
  assert.match(tree.stdout, /root available 19\.35 USD/);
  assert.match(tree.stdout, /ledger invariants: ok/);
  const ledger = cli(["inspect", "--run", s.runId, "--db", db, "--view", "ledger", "--json"]).json as { entries: { kind: string }[]; invariantViolations: string[] };
  assert.deepEqual(ledger.invariantViolations, []);
  assert.equal(ledger.entries.filter((e) => e.kind === "close_child").length, 2);
  const events = cli(["inspect", "--run", s.runId, "--db", db, "--view", "events", "--json"]).json as { kind: string }[];
  for (const k of ["run.created", "agent.spawned", "wait.blocked", "wait.woken", "model.settled", "account.closed", "run.status"]) {
    assert.ok(events.some((e) => e.kind === k), `missing event ${k}`);
  }
});

test("variant: B requests an ungranted model → denied, never sent, subtree cancelled, budget explained", () => {
  const { config, db, log } = setup("denied-model");
  const r = cli(["run", "--config", config, "--db", db, "--slots", "1", "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const s = summary(r);
  assert.equal(s.status, "completed");
  assert.deepEqual(s.invariantViolations, []);
  const [root, a, b] = s.agents;
  assert.equal(root!.status, "succeeded");
  assert.equal(a!.status, "succeeded");
  assert.equal(b!.status, "cancelled");
  assert.match(b!.reason ?? "", /killed by/);

  // The gateway never received a request for the ungranted model.
  const reqs = readRequestLog(log);
  assert.ok(reqs.length > 0);
  assert.ok(reqs.every((x) => x.modelId === "fixture:standard"), "no request for fixture:premium");

  const handle = new DatabaseSync(db, { readOnly: true });
  const setModel = handle.prepare("SELECT result_json FROM syscalls WHERE agent_id = ? AND name = 'set_model'").get(b!.id) as { result_json: string };
  const res = JSON.parse(setModel.result_json);
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "DENIED");
  const denied = handle.prepare("SELECT data_json FROM events WHERE run_id = ? AND kind = 'authz.denied'").all(s.runId) as { data_json: string }[];
  assert.equal(denied.length, 1);
  assert.equal(JSON.parse(denied[0]!.data_json).action, "set_model");
  // B's pending wait got a CANCELLED result rather than being left dangling.
  const bWait = handle.prepare("SELECT result_json FROM syscalls WHERE agent_id = ? AND name = 'wait'").get(b!.id) as { result_json: string };
  assert.equal(JSON.parse(bWait.result_json).error.code, "CANCELLED");
  handle.close();
  assertOneResultPerCall(db, s.runId);

  // Remaining budget is explainable: 20 − A 0.40 − B 0.25 (B's spend before the denial).
  assert.equal(b!.spent, "250000");
  assert.equal(a!.spent, "400000");
  assert.equal(s.rootAvailable, "19350000");
  assert.ok(b!.accountClosed && a!.accountClosed);
});

test("control: a Root that never spawns uses the same entry, protocol and state machine", () => {
  const { config, db } = setup("solo");
  const r = cli(["run", "--config", config, "--db", db, "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const s = summary(r);
  assert.equal(s.agents.length, 1);
  assert.equal(s.rootStatus, "succeeded");
  assert.equal(s.rootAvailable, "20000000");
  assertOneResultPerCall(db, s.runId);
});

test("initial-model smoke: start on the small model, escalate per turn, step back down", () => {
  const { config, db, log } = setup("escalate");
  const r = cli(["run", "--config", config, "--db", db, "--json"]);
  assert.equal(r.code, 0, r.stderr);
  const s = summary(r);
  assert.equal(s.rootStatus, "succeeded");
  const models = readRequestLog(log).map((x) => `${x.modelId}/${x.effort}`);
  assert.deepEqual(models, [
    "fixture:small/low", "fixture:small/low", "fixture:premium/high", "fixture:premium/high", "fixture:small/low",
  ]);
  // Only the premium turn that emitted 1000 output tokens is billed: 1000 × 500 microUSD.
  assert.equal(s.treeSpend, "500000");
  const handle = new DatabaseSync(db, { readOnly: true });
  const lm = handle.prepare("SELECT result_json FROM syscalls WHERE run_id = ? AND name = 'list_models'").get(s.runId) as { result_json: string };
  const listed = JSON.parse(lm.result_json).value as { id: string; capabilityEvidence: { source: string }[] }[];
  assert.deepEqual(listed.map((m) => m.id), ["fixture:small", "fixture:standard", "fixture:premium"]);
  // Unevaluated models report no evidence (unknown), never a made-up score.
  assert.deepEqual(listed.map((m) => m.capabilityEvidence.length), [0, 1, 1]);
  assert.ok(listed.flatMap((m) => m.capabilityEvidence).every((e) => e.source === "benchmark"));
  handle.close();
});

test("four slots give the same outcome as one", () => {
  const { config, db } = setup("main");
  const s = summary(cli(["run", "--config", config, "--db", db, "--slots", "4", "--json"]));
  assert.equal(s.status, "completed");
  assert.equal(s.rootAvailable, "19350000");
  assert.deepEqual(s.invariantViolations, []);
});
