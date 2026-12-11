// DESIGN §25.4 acceptance for goal contracts, offline with the fixture model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { Store } from "../../src/store/db.ts";
import { Kernel } from "../../src/kernel/kernel.ts";
import { Goals, keygen, signDocument, revokeAuthority, type Signed, type GoalAuthorization } from "../../src/goal/goal.ts";
import { checkInvariants } from "../../src/ledger/ledger.ts";
import { projectMessages } from "../../src/context/context.ts";
import { GRANT_ROOT, OBJ, e2eConfig } from "../fixtures/e2e.ts";
import { FAR, auth, evaluation, evolveContract, goalRunConfig, reachContract, world } from "../helpers/goals.ts";

const kinds = (goals: Goals, id: string) => (goals.history(id).events as { kind: string }[]).map((e) => e.kind);
const rejects = async (p: Promise<unknown> | (() => unknown), code: string) => {
  await assert.rejects(async () => (typeof p === "function" ? p() : p), (e: Error & { code?: string }) => {
    assert.equal(e.code, code, e.message);
    return true;
  });
};

test("goal creation, version conflict, and authorisation replay", async () => {
  const w = world();
  const c = reachContract();
  const g = w.goals.authorize(c, auth(w.owner, c, 1), 0);
  assert.equal(g.status, "active");
  assert.equal(g.revision, 1);
  assert.equal(g.budget, "5000000");

  // Creating the same goal again at expectedRevision 0 is a version conflict.
  await rejects(() => w.goals.authorize(c, auth(w.owner, c, 1), 0), "CONFLICT");
  // A revision against a stale expected revision is a conflict, even with a valid signature.
  const c2 = { ...c, stopConditions: [...c.stopConditions, "operator stop"] };
  const a2 = auth(w.owner, c2, 2);
  await rejects(() => w.goals.authorize(c2, a2, 0), "CONFLICT");
  assert.equal(w.goals.authorize(c2, a2, 1).revision, 2);
  // The same signed authorisation cannot be used twice.
  await rejects(() => w.goals.authorize(c2, a2, 2), "DENIED");
  assert.deepEqual(kinds(w.goals, c.id), [
    "goal.created", "goal.revision_rejected", "goal.revision_rejected", "goal.revised", "goal.revision_rejected",
  ]);
});

test("unauthorised root-goal changes are rejected and leave the goal untouched", async () => {
  const w = world();
  const c = reachContract();
  w.goals.authorize(c, auth(w.owner, c, 1), 0);
  const easier = { ...c, metrics: c.metrics.map((m) => (m.name === "quality" ? { ...m, threshold: 10 } : m)) };
  const stranger = keygen();
  const forged = auth(w.owner, easier, 2) as Signed<GoalAuthorization>;
  const cases: [string, unknown][] = [
    ["unsigned", auth(w.owner, easier, 2).payload],
    ["unknown key", auth(stranger, easier, 2)],
    ["evaluator key cannot authorise", auth(w.evaluator, easier, 2)],
    ["signature over a different payload", { ...forged, payload: { ...forged.payload, budget: "999000000" } }],
    ["hash covers the old contract", auth(w.owner, easier, 2, { contractSha256: auth(w.owner, c, 2).payload.contractSha256 })],
    ["wrong revision", auth(w.owner, easier, 3)],
    ["other goal", auth(w.owner, easier, 2, { goalId: "goal-other" })],
    ["deadline already passed", auth(w.owner, easier, 2, { deadlineAt: "2020-01-01T00:00:00Z" })],
  ];
  for (const [label, doc] of cases) {
    await assert.rejects(async () => w.goals.authorize(easier, doc, 1), (e: Error & { code?: string }) => {
      assert.ok(e.code === "DENIED", `${label}: ${e.code} ${e.message}`);
      return true;
    });
  }
  // A revoked authority can no longer authorise.
  revokeAuthority(w.store, signDocument({}, w.owner.privateKeyPem).keyId);
  await rejects(() => w.goals.authorize(easier, auth(w.owner, easier, 2), 1), "DENIED");

  const v = w.goals.view(c.id);
  assert.equal(v.revision, 1);
  assert.equal(v.contract.metrics.find((m) => m.name === "quality")!.threshold, 85);
  assert.equal(kinds(w.goals, c.id).filter((k) => k === "goal.revision_rejected").length, cases.length + 1);
});

test("an AI-proposed draft cannot fund work until it is authorised", async () => {
  const w = world();
  const c = reachContract("goal-draft");
  const d = w.goals.propose(c);
  assert.equal(d.status, "draft");
  assert.equal(d.revision, 0);
  await rejects(() => w.goals.startRun(c.id, goalRunConfig(), "4000000"), "DENIED");
  const g = w.goals.authorize(c, auth(w.owner, c, 1), 0);
  assert.equal(g.status, "active");
  assert.deepEqual(kinds(w.goals, c.id), ["goal.proposed", "goal.activated"]);
});

test("runs and subgoals cannot exceed the goal's budget, scope or deadline", async () => {
  const w = world();
  const c = reachContract();
  const deadline = new Date(Date.now() + 3_600_000).toISOString().replace(/\.\d+Z$/, "Z");
  w.goals.authorize(c, auth(w.owner, c, 1, { deadlineAt: deadline }), 0);
  // More than the authorisation allows in one run.
  await rejects(() => w.goals.startRun(c.id, goalRunConfig(), "6000000"), "BUDGET_EXHAUSTED");
  // Wider scope than authorised (a tool the goal grant does not hold).
  const wide = goalRunConfig();
  wide.run.requestedGrant = { ...GRANT_ROOT, toolIds: ["artifact.put", "files.write"] };
  wide.policy = { ...wide.policy, toolIds: ["artifact.put", "files.write"] };
  await rejects(() => w.goals.startRun(c.id, wide, "4000000"), "DENIED");

  // A valid run: deadline clipped to the goal's, objective is the authorised one.
  const cfg = goalRunConfig();
  cfg.run.objective = "something the operator did not authorise";
  const runId = w.goals.startRun(c.id, cfg, "4000000");
  const run = w.store.get<{ objective: string; deadline_at: number; goal_revision: number }>("SELECT objective, deadline_at, goal_revision FROM runs WHERE id = ?", runId)!;
  assert.equal(run.objective, c.objective);
  assert.equal(run.deadline_at, Date.parse(deadline));
  assert.equal(run.goal_revision, 1);
  // While that run holds 4 USD, a second one cannot take another 4 (5 authorised).
  await rejects(() => w.goals.startRun(c.id, goalRunConfig(), "4000000"), "BUDGET_EXHAUSTED");

  // The clipped deadline binds subgoals too: the root's spawn asks for a 2099 deadline and is refused.
  const clipped = await w.kernel.drive(runId, { slots: 1 });
  const denied = w.store.get<{ result_json: string }>("SELECT result_json FROM syscalls WHERE run_id = ? AND name = 'spawn'", runId)!;
  assert.equal(JSON.parse(denied.result_json).error.code, "DENIED");
  assert.match(JSON.parse(denied.result_json).error.message, /deadlineAt later/);
  assert.equal(clipped.treeSpend, "0");

  // Same tree under a goal whose deadline covers the children's: runs to completion.
  const far = reachContract("goal-far");
  w.goals.authorize(far, auth(w.owner, far, 1), 0);
  const okRun = w.goals.startRun(far.id, goalRunConfig(), "4000000");
  const sum = await w.kernel.drive(okRun, { slots: 1 });
  assert.equal(sum.rootStatus, "succeeded");
  assert.equal(sum.treeSpend, "650000");
  // Only what was actually used stays committed once the run finishes.
  const v = w.goals.view(far.id);
  assert.equal(v.committed, "650000");
  assert.equal(v.remaining, "4350000");
  // The goal contract is in every agent's trusted header.
  const root = w.store.get<any>("SELECT * FROM agents WHERE id = ?", sum.rootId);
  const header = projectMessages(w.store, root, GRANT_ROOT)[0] as { content: string };
  const facts = JSON.parse(header.content.slice(header.content.indexOf("\n{") + 1));
  assert.deepEqual([facts.goal.id, facts.goal.revision, facts.goal.metrics[0].threshold], ["goal-far", 1, 85]);

  // Inside a run, a subgoal (spawn) that asks for more than its parent holds is refused by the ledger.
  const greedy = e2eConfig("main");
  const steps = greedy.gateway.scripts[OBJ.root]!;
  (steps[0]!.calls![0]!.args as { budget: string }).budget = "4000000";
  steps.splice(1, 3, { calls: [{ name: "exit", args: { summary: "spawn refused" } }] });
  const r2 = w.goals.startRun(far.id, greedy, "3000000");
  await w.kernel.drive(r2, { slots: 1 });
  const spawn = w.store.get<{ result_json: string }>("SELECT result_json FROM syscalls WHERE run_id = ? AND name = 'spawn'", r2)!;
  assert.equal(JSON.parse(spawn.result_json).error.code, "BUDGET_EXHAUSTED");
  assert.deepEqual(checkInvariants(w.store, runId), []);
  assert.deepEqual(checkInvariants(w.store, r2), []);
});

test("pause stops new work, resume re-checks authority, stop and restart are idempotent", async () => {
  const w = world();
  const c = evolveContract();
  w.goals.authorize(c, auth(w.owner, c, 1), 0);
  const cfg = e2eConfig("solo");
  cfg.gateway.scripts = {
    [c.objective]: [
      { calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 300 } }] },
      { calls: [{ name: "exit", args: { summary: "woke and finished" } }] },
    ],
  };
  const runId = w.goals.startRun(c.id, cfg, "2000000");
  const driving = w.kernel.drive(runId, { slots: 1 });
  await sleep(80);
  await w.goals.pause(c.id);
  await w.goals.pause(c.id); // no-op
  const paused = await driving;
  assert.equal(paused.outcome, "paused");
  await sleep(400); // the wait times out while paused; nothing may run
  assert.equal((await w.kernel.drive(runId)).outcome, "paused");
  const turns = () => w.store.get<{ n: number }>("SELECT count(*) AS n FROM operation_intents WHERE run_id = ?", runId)!.n;
  assert.equal(turns(), 1);

  // Resume re-verifies the authorisation: with the key revoked, the goal is blocked, not resumed.
  const keyId = signDocument({}, w.owner.privateKeyPem).keyId;
  w.store.tx(() => w.store.run("UPDATE authorities SET revoked_at = 1 WHERE key_id = ?", keyId));
  assert.equal((await w.goals.resume(c.id)).status, "blocked");
  w.store.tx(() => w.store.run("UPDATE authorities SET revoked_at = NULL WHERE key_id = ?", keyId));
  assert.equal((await w.goals.resume(c.id)).status, "active");
  const done = await w.kernel.resume(runId);
  assert.equal(done.rootStatus, "succeeded");
  assert.equal(turns(), 2);

  // A second run, then stop; stop twice, then again after a "restart" (new process state over the same DB).
  const r2 = w.goals.startRun(c.id, cfg, "2000000");
  const before = w.goals.view(c.id);
  await w.goals.stop(c.id);
  await w.goals.stop(c.id);
  const restarted = new Goals(new Kernel(new Store(w.store.path)));
  const after = await restarted.stop(c.id);
  assert.equal(after.status, "stopped");
  assert.equal(after.spent, before.spent);
  assert.equal(after.runs.find((r) => r.runId === r2)!.rootStatus, "cancelled");
  assert.equal(kinds(restarted, c.id).filter((k) => k === "goal.stopped").length, 1);
  await rejects(restarted.resume(c.id), "CONFLICT");
  await rejects(async () => restarted.startRun(c.id, cfg, "1000000"), "DENIED");
  for (const r of after.runs) assert.deepEqual(checkInvariants(restarted.kernel.store, r.runId), []);
  const settled = restarted.kernel.store.get<{ n: number }>(
    "SELECT count(*) AS n FROM events WHERE run_id = ? AND kind = 'account.closed'", r2,
  );
  assert.ok(settled!.n <= 1);
});

test("a reach goal completes only on a passing independent evaluation", async () => {
  const w = world();
  const c = reachContract();
  w.goals.authorize(c, auth(w.owner, c, 1), 0);
  const cfg = e2eConfig("solo");
  cfg.gateway.scripts = { [c.objective]: [{ calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 60000 } }] }] };
  const runId = w.goals.startRun(c.id, cfg, "1000000");
  const driving = w.kernel.drive(runId); // root blocks in wait; the driver stays live
  await sleep(50);

  // Self-report (unsigned) with perfect numbers: kept as evidence, never completes.
  let v = await w.goals.evaluate(c.id, evaluation(null, c.id, 1, { quality: 100, cost_per_game: 0.1 }));
  assert.equal(v.status, "active");
  // Signed by the goal owner (not an evaluator): untrusted.
  v = await w.goals.evaluate(c.id, evaluation(w.owner, c.id, 1, { quality: 100, cost_per_game: 0.1 }));
  assert.equal(v.status, "active");
  // Independent but failing.
  v = await w.goals.evaluate(c.id, evaluation(w.evaluator, c.id, 1, { quality: 84, cost_per_game: 0.5 }));
  assert.equal(v.status, "active");
  // Passing numbers under a different rubric version do not count.
  v = await w.goals.evaluate(c.id, evaluation(w.evaluator, c.id, 1, { quality: 90, cost_per_game: 0.5 }, { rubricVersion: "rubric-v2" }));
  assert.equal(v.status, "active");
  assert.deepEqual(v.evaluations.map((e) => [e.trusted, e.passed]), [[false, false], [false, false], [true, false], [true, false]]);

  // Passing and independent: completed, and its open run is settled.
  const pass = evaluation(w.evaluator, c.id, 1, { quality: 90, cost_per_game: 0.5 });
  v = await w.goals.evaluate(c.id, pass);
  assert.equal(v.status, "completed");
  assert.equal((await driving).outcome, "completed"); // the live driver saw the cancel and settled
  v = w.goals.view(c.id);
  assert.equal(v.runs[0]!.rootStatus, "cancelled");
  assert.equal(v.runs[0]!.status, "completed");
  // Replaying the same evaluation changes nothing.
  const again = await w.goals.evaluate(c.id, pass);
  assert.equal(again.evaluations.length, 5);
  await rejects(async () => w.goals.startRun(c.id, cfg, "1000000"), "DENIED");
  assert.deepEqual(checkInvariants(w.store, runId), []);
});

test("revisions keep history and old evaluations do not satisfy a new standard", async () => {
  const w = world();
  const c = reachContract();
  w.goals.authorize(c, auth(w.owner, c, 1), 0);
  await w.goals.evaluate(c.id, evaluation(w.evaluator, c.id, 1, { quality: 80, cost_per_game: 0.5 }));
  const stricter = { ...c, metrics: c.metrics.map((m) => (m.name === "quality" ? { ...m, threshold: 95, rubricVersion: "rubric-v2" } : m)) };
  w.goals.authorize(stricter, auth(w.owner, stricter, 2), 1);
  // An evaluation made against revision 1 passes the old bar but is not applied to revision 2.
  let v = await w.goals.evaluate(c.id, evaluation(w.evaluator, c.id, 1, { quality: 90, cost_per_game: 0.5 }));
  assert.equal(v.status, "active");
  assert.equal(v.evaluations.at(-1)!.trusted, false);
  const h = w.goals.history(c.id);
  assert.deepEqual((h.revisions as { revision: number }[]).map((r) => r.revision), [1, 2]);
  assert.equal((h.revisions as any[])[0].contract.metrics[0].threshold, 85);
  assert.equal((h.revisions as any[])[1].contract.metrics[0].threshold, 95);
  assert.throws(() => w.store.run("DELETE FROM goal_revisions"), /append-only/);
  assert.throws(() => w.store.run("UPDATE goal_evaluations SET passed = 1"), /append-only/);
  v = await w.goals.evaluate(c.id, evaluation(w.evaluator, c.id, 2, { quality: 96, cost_per_game: 0.5 }, { rubricVersion: "rubric-v2" }));
  // cost_per_game still uses rubric-v1 in the contract, so this evaluation must report it under v1.
  assert.equal(v.status, "active");
  const ev = evaluation(w.evaluator, c.id, 2, { quality: 96, cost_per_game: 0.5 }) as Signed<any>;
  ev.payload.metrics.quality.rubricVersion = "rubric-v2";
  v = await w.goals.evaluate(c.id, signDocument(ev.payload, w.evaluator.privateKeyPem));
  assert.equal(v.status, "completed");
});

test("a continuous goal expires at its authorised deadline and stops consuming", async () => {
  const w = world();
  const c = evolveContract();
  const deadline = new Date(Date.now() + 2000).toISOString().replace(/\.\d+Z$/, "Z");
  w.goals.authorize(c, auth(w.owner, c, 1, { deadlineAt: deadline }), 0);
  const cfg = e2eConfig("solo");
  cfg.gateway.scripts = { [c.objective]: [{ calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 3_600_000 } }] }] };
  const runId = w.goals.startRun(c.id, cfg, "1000000");
  const sum = await w.kernel.drive(runId); // run deadline was clipped to the goal's, so it ends on its own
  assert.equal(sum.rootStatus, "failed");
  assert.match(sum.agents[0]!.reason ?? "", /deadline/);
  await sleep(Math.max(0, Date.parse(deadline) - Date.now() + 50));
  const v = await w.goals.refresh(c.id);
  assert.equal(v.status, "expired");
  await rejects(async () => w.goals.startRun(c.id, cfg, "100000"), "DENIED");
  assert.equal((await w.goals.refresh(c.id)).status, "expired");
  assert.equal(kinds(w.goals, c.id).filter((k) => k === "goal.expired").length, 1);
});

test("the same runtime accepts a newly authorised goal without changes", async () => {
  const w = world();
  const a = reachContract("goal-a");
  w.goals.authorize(a, auth(w.owner, a, 1), 0);
  const r1 = w.goals.startRun(a.id, goalRunConfig(), "4000000");
  assert.equal((await w.kernel.drive(r1)).rootStatus, "succeeded");
  await w.goals.evaluate(a.id, evaluation(w.evaluator, a.id, 1, { quality: 90, cost_per_game: 0.65 }));
  assert.equal(w.goals.view(a.id).status, "completed");

  const b = { ...evolveContract("goal-b", "Different domain: write a haiku artifact about tide pools"), metrics: [] };
  w.goals.authorize(b, auth(w.owner, b, 1, { budget: "1000000" }), 0);
  const cfg = e2eConfig("solo");
  cfg.gateway.scripts = { [b.objective]: e2eConfig("solo").gateway.scripts[OBJ.root]! };
  const r2 = w.goals.startRun(b.id, cfg, "1000000");
  const s2 = await w.kernel.drive(r2);
  assert.equal(s2.rootStatus, "succeeded");
  assert.equal(w.goals.view(b.id).runs[0]!.runId, r2);
  assert.equal(w.goals.view(a.id).runs.length, 1);
});

void FAR;
