// §10 recovery table and §11 fault injection, through the real CLI: the run is
// SIGKILLed at a boundary, then `goalkernel resume` must converge with the
// ledger, idempotency and per-call results intact.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cli, summary, tmp, writeConfig } from "../helpers/cli.ts";
import { e2eConfig, OBJ } from "../fixtures/e2e.ts";
import { readRequestLog } from "../../src/model/fixture.ts";
import type { FixtureRunConfig as RunConfig } from "../../src/kernel/kernel.ts";
import type { ExecutionMetrics as Metrics } from "../../src/economics/metrics.ts";

/** B re-runs a lost turn in these scenarios, so it needs headroom beyond the 0.80 USD of the base fixture. */
function roomyB(c: RunConfig) {
  const spawnB = c.gateway.scripts[OBJ.a]![0]!.calls![0]!.args as { budget: string };
  spawnB.budget = "1500000";
}

function crashThenResume(fault: string, mutate: (c: RunConfig) => void = () => {}) {
  const dir = tmp();
  const log = join(dir, "requests.jsonl");
  const cfg = e2eConfig("main", log);
  mutate(cfg);
  const config = writeConfig(dir, cfg);
  const db = join(dir, "ak.db");
  const runId = "run_" + fault.replace(/[^a-z0-9]/gi, "_");
  const first = cli(["run", "--config", config, "--db", db, "--slots", "1", "--run-id", runId, "--json"], { GOALKERNEL_FAULT: fault });
  assert.equal(first.signal ?? (first.code === 137 ? "SIGKILL" : null), "SIGKILL", `expected crash at ${fault}: ${first.stderr}`);
  const resumed = cli(["resume", "--run", runId, "--db", db, "--json"]);
  return { dir, db, log, runId, resumed };
}

function audit(db: string, runId: string) {
  const h = new DatabaseSync(db, { readOnly: true });
  const pending = h.prepare("SELECT count(*) AS n FROM syscalls WHERE run_id = ? AND state != 'done'").get(runId) as { n: number };
  const dupSettles = h.prepare(
    "SELECT ref, count(*) AS n FROM ledger_entries WHERE run_id = ? AND kind = 'settle' GROUP BY ref HAVING n > 1",
  ).all(runId);
  const dupResults = h.prepare(
    `SELECT s.id FROM syscalls s WHERE s.run_id = ? AND
       (SELECT count(*) FROM context_entries c WHERE c.agent_id = s.agent_id AND c.source = 'syscall:' || s.id) != 1`,
  ).all(runId);
  h.close();
  assert.equal(pending.n, 0, "every call has a result");
  assert.deepEqual(dupSettles, [], "no reservation settled twice");
  assert.deepEqual(dupResults, [], "exactly one projected result per call");
}

test("crash after B's settlement, before its results are projected → identical outcome, no double charge", () => {
  const { db, log, runId, resumed } = crashThenResume("after_settle@B:");
  assert.equal(resumed.code, 0, resumed.stderr);
  const s = summary(resumed);
  assert.equal(s.status, "completed");
  assert.ok(s.agents.every((a) => a.status === "succeeded"));
  assert.equal(s.rootAvailable, "19350000");
  assert.equal(s.agents[2]!.spent, "250000");
  assert.deepEqual(s.invariantViolations, []);
  // B's first step reached the provider once; the resumed run replayed the persisted batch instead.
  const bSteps = readRequestLog(log).filter((x) => x.objective === OBJ.b).map((x) => x.step);
  assert.deepEqual(bSteps, [0, 1]);
  audit(db, runId);
});

// Boundaries where the model call is not repeated, so the final balance must equal the uncrashed run.
for (const fault of [
  "after_reserve@A:", "after_reserve@B:", "after_dispatch@B:", "after_settle@ROOT:#2", "after_settle@A:#3",
  "before_syscall@B:", "after_syscall@B:", "before_syscall@A:#2", "after_syscall@ROOT:#1",
]) {
  test(`crash at ${fault} → resume converges to 19.35 USD`, () => {
    const { db, runId, resumed } = crashThenResume(fault);
    assert.equal(resumed.code, 0, resumed.stderr + resumed.stdout);
    const s = summary(resumed);
    assert.equal(s.status, "completed");
    assert.ok(s.agents.every((a) => a.status === "succeeded"), JSON.stringify(s.agents.map((a) => [a.status, a.reason])));
    assert.equal(s.rootAvailable, "19350000");
    assert.deepEqual(s.invariantViolations, []);
    audit(db, runId);
  });
}

test("crash after the provider answered but before settlement → reconciled from the provider record, turn re-run and billed again", () => {
  const { db, log, runId, resumed } = crashThenResume("before_settle@B:", roomyB);
  assert.equal(resumed.code, 0, resumed.stderr);
  const s = summary(resumed);
  assert.equal(s.status, "completed");
  // The lost response was really charged by the provider, and the redo is charged too: B = 2 × 0.25.
  assert.equal(s.agents[2]!.spent, "500000");
  assert.equal(s.rootAvailable, "19100000");
  assert.deepEqual(readRequestLog(log).filter((x) => x.objective === OBJ.b).map((x) => x.step), [0, 0, 1]);
  const h = new DatabaseSync(db, { readOnly: true });
  const states = h.prepare("SELECT state FROM operation_intents WHERE run_id = ? AND state = 'reconciled'").all(runId);
  h.close();
  assert.equal(states.length, 1);
  const m = cli(["inspect", "--run", runId, "--db", db, "--view", "metrics", "--json"]).json as Metrics;
  assert.equal(m.retries, 1, "B's first turn was answered twice by the provider");
  assert.equal(m.confirmedCharge, s.treeSpend);
  assert.deepEqual(m.discrepancies, []);
  audit(db, runId);
});

test("unknown provider outcome is held, keeps the run settling, and is booked conservatively on request", () => {
  const { db, runId, resumed } = crashThenResume("before_settle@B:", (c) => { roomyB(c); c.gateway.reconcile = "unknown"; });
  assert.equal(resumed.code, 3, "settling exit code");
  const s = summary(resumed);
  assert.equal(s.status, "settling");
  assert.equal(s.rootStatus, "succeeded", "operation terminal is published");
  assert.equal(s.heldReservations.length, 1);
  assert.equal(s.heldReservations[0]!.amount, "500000", "full quote stays reserved");
  assert.equal(s.uncertainAttempts.length, 1);
  assert.ok(!s.agents[2]!.accountClosed, "B's account cannot close with an unknown charge");
  assert.ok(!s.agents[1]!.accountClosed, "nor can A's");
  assert.deepEqual(s.invariantViolations, []);
  const held = cli(["inspect", "--run", runId, "--db", db, "--view", "metrics", "--json"]).json as Metrics;
  assert.equal(held.heldModelCalls, 1);
  assert.equal(held.unsettledReserved, "500000");
  assert.equal(held.conservativeUpperBound, String(Number(held.confirmedCharge) + 500000));
  assert.deepEqual(held.discrepancies, []);

  const done = cli(["reconcile", "--run", runId, "--db", db, "--conservative", "--json"]);
  assert.equal(done.code, 0, done.stderr);
  const f = summary(done);
  assert.equal(f.status, "completed");
  // Upper bound 0.50 for the unknown attempt + 0.25 for the redo + A 0.40.
  assert.equal(f.agents[2]!.spent, "750000");
  assert.equal(f.rootAvailable, "18850000");
  assert.deepEqual(f.invariantViolations, []);
  const fm = cli(["inspect", "--run", runId, "--db", db, "--view", "metrics", "--json"]).json as Metrics;
  assert.equal(fm.heldModelCalls, 0);
  assert.equal(fm.confirmedCharge, "1150000");
  assert.deepEqual(fm.discrepancies, []);
  audit(db, runId);
});

test("resuming a completed run is a no-op", () => {
  const { db, runId, resumed } = crashThenResume("after_settle@B:");
  assert.equal(resumed.code, 0);
  const again = cli(["resume", "--run", runId, "--db", db, "--json"]);
  assert.equal(again.code, 0);
  assert.equal(summary(again).rootAvailable, "19350000");
});

test("a redo that no longer fits the budget fails explainably instead of overspending", () => {
  const { resumed } = crashThenResume("before_settle@B:");
  assert.equal(resumed.code, 2);
  const s = summary(resumed);
  assert.equal(s.status, "completed");
  assert.match(s.agents[2]!.reason ?? "", /^BUDGET_EXHAUSTED: available 300000 < quote 500000/);
  assert.equal(s.rootAvailable, "19100000");
  assert.deepEqual(s.invariantViolations, []);
});

test("user cancel of a crashed run cancels the live subtree and still settles every account", () => {
  const dir = tmp();
  const config = writeConfig(dir, e2eConfig("main", join(dir, "requests.jsonl")));
  const db = join(dir, "ak.db");
  const first = cli(["run", "--config", config, "--db", db, "--run-id", "run_cancel", "--json"], { GOALKERNEL_FAULT: "after_settle@B:" });
  assert.equal(first.signal ?? "SIGKILL", "SIGKILL");
  const r = cli(["cancel", "--run", "run_cancel", "--db", db, "--json"]);
  assert.equal(r.code, 2, r.stderr);
  const s = summary(r);
  assert.equal(s.status, "completed");
  assert.deepEqual(s.agents.map((a) => a.status), ["cancelled", "cancelled", "cancelled"]);
  // B's 0.25 was settled before the crash; nothing else was billed.
  assert.equal(s.treeSpend, "250000");
  assert.equal(s.rootAvailable, "19750000");
  assert.deepEqual(s.invariantViolations, []);
  audit(db, "run_cancel");
});
