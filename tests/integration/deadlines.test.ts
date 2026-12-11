// Grant deadlines (§3 GrantRequest.deadlineAt, §7.1): narrowing only, enforced
// at spawn, at every turn, and on waits, so a run converges at the deadline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calls, rootOnly, runInProcess } from "../helpers/inproc.ts";
import { GRANT_B, OBJ } from "../fixtures/e2e.ts";

const M = { modelId: "fixture:standard", effort: "low", maxOutputTokens: 1000 };

test("a child whose grant expires while waiting is woken at its deadline and fails explainably", async () => {
  const soon = new Date(Date.now() + 400).toISOString();
  const { store, runId, summary } = await runInProcess(rootOnly([
    { calls: [
      { name: "spawn", args: { objective: OBJ.b, grant: { ...GRANT_B, deadlineAt: soon }, budget: "100000", model: M } },
      { name: "spawn", args: { objective: OBJ.b, grant: { ...GRANT_B, deadlineAt: "2000-01-01T00:00:00Z" }, budget: "100000", model: M } },
    ] },
    { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: "$all:spawn.agentId", mode: "all" }, timeoutMs: 60000 } }] },
    { calls: [{ name: "exit", args: { summary: "child expired" } }] },
  ], (c) => {
    // The child waits an hour for mail that never comes.
    c.gateway.scripts[OBJ.b] = [{ calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 3_600_000 } }] }];
  }));
  const cs = calls(store, runId);
  const rootCalls = cs.filter((c) => c.agent_id === summary.rootId);
  assert.equal(rootCalls[1]!.result.error?.code, "INVALID_ARGUMENT", "a deadline already in the past is refused at spawn");
  assert.match(rootCalls[1]!.result.error!.message, /past/);
  assert.equal(summary.status, "completed");
  assert.equal(summary.agents.length, 2);
  const child = summary.agents[1]!;
  assert.equal(child.status, "failed");
  assert.match(child.reason ?? "", /deadline passed/);
  const childWait = cs.find((c) => c.agent_id === child.id && c.name === "wait")!;
  assert.deepEqual(childWait.result.value, { kind: "timeout" });
  assert.equal(summary.rootStatus, "succeeded");
  assert.deepEqual(summary.invariantViolations, []);
});

test("spawn cannot extend a deadline beyond the parent's", async () => {
  const { store, runId } = await runInProcess(rootOnly([
    { calls: [{ name: "spawn", args: { objective: OBJ.b, grant: { ...GRANT_B, deadlineAt: "2100-01-01T00:00:00Z" }, budget: "1", model: M } }] },
    { calls: [{ name: "exit", args: { summary: "x" } }] },
  ]));
  const r = calls(store, runId)[0]!.result;
  assert.equal(r.error?.code, "DENIED");
  assert.match(r.error!.message, /deadlineAt later than parent's/);
});
