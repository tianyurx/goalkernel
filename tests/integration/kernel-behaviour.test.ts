// Dispatcher and lifecycle rules (§3.1, §4, §5, §7.1) exercised in-process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calls, rootOnly, runInProcess } from "../helpers/inproc.ts";
import { GRANT_A, GRANT_B, GRANT_ROOT, OBJ } from "../fixtures/e2e.ts";
import type { FixtureStep } from "../../src/model/fixture.ts";

const M = { modelId: "fixture:standard", effort: "low", maxOutputTokens: 1000 };
const exit: FixtureStep = { calls: [{ name: "exit", args: { summary: "done" } }] };
const err = (c: { result: { error?: { code: string } } }) => c.result.error?.code;

test("wait/exit not at the tail rejects the whole batch with a visible error", async () => {
  const { store, runId, summary } = await runInProcess(rootOnly([
    { calls: [{ name: "exit", args: { summary: "too early" } }, { name: "budget_status", args: {} }] },
    exit,
  ]));
  const cs = calls(store, runId);
  assert.deepEqual(cs.slice(0, 2).map(err), ["INVALID_ARGUMENT", "INVALID_ARGUMENT"]);
  assert.match(cs[0]!.result.error!.message, /single last call/);
  assert.equal(summary.rootStatus, "succeeded", "second turn exits normally");
});

test("two consecutive turns without tool calls fail the agent", async () => {
  const { summary } = await runInProcess(rootOnly([{ text: "thinking" }, { text: "still thinking" }, exit]));
  assert.equal(summary.rootStatus, "failed");
  assert.match(summary.agents[0]!.reason ?? "", /no progress/);
});

test("spawn denials: wider grant, wrong depth, unknown syscall, M3 syscall, child budget", async () => {
  const { store, runId, summary } = await runInProcess(rootOnly([
    { calls: [
      { name: "spawn", args: { objective: "x", grant: { ...GRANT_A, toolIds: ["artifact.put", "files.read"] }, budget: "1", model: M } },
      { name: "spawn", args: { objective: "x", grant: { ...GRANT_A, maxDepthRemaining: 2 }, budget: "1", model: M } },
      { name: "spawn", args: { objective: "x", grant: GRANT_A, budget: "999000000", model: M } },
      { name: "spawn", args: { objective: "x", grant: GRANT_B, budget: "1", model: { ...M, modelId: "fixture:premium" } } },
      { name: "sudo", args: {} },
      { name: "remember", args: { scope: "project", kind: "fact", text: "x" } },
      { name: "spawn", args: { objective: "x", grant: GRANT_A, budget: "1", model: M, callerId: "root" } },
    ] },
    exit,
  ]));
  assert.deepEqual(calls(store, runId).slice(0, 7).map(err), [
    "DENIED", "DENIED", "BUDGET_EXHAUSTED", "DENIED", "INVALID_ARGUMENT", "UNSUPPORTED", "INVALID_ARGUMENT",
  ]);
  assert.equal(summary.agents.length, 1, "no agent was created by a refused spawn");
  assert.equal(summary.rootAvailable, "20000000", "refused spawns move no money");
});

test("only granted capabilities are offered; a leaf cannot spawn or kill", async () => {
  const leafGrant = { ...GRANT_B };
  const cfg = rootOnly([
    { calls: [{ name: "spawn", args: { objective: OBJ.b, grant: leafGrant, budget: "100000", model: M } }] },
    { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 5000 } }] },
    exit,
  ]);
  cfg.gateway.scripts[OBJ.b] = [
    { calls: [
      { name: "spawn", args: { objective: "y", grant: leafGrant, budget: "1", model: M } },
      { name: "kill", args: { childId: "ag_x", reason: "x" } },
      { name: "send", args: { to: "ag_not_related", body: "hi" } },
      { name: "execute", args: { toolId: "files.read", input: { path: "/etc/passwd" } } },
    ] },
    exit,
  ];
  const { store, runId, summary } = await runInProcess(cfg);
  const b = summary.agents[1]!;
  assert.deepEqual(calls(store, runId).filter((c) => c.agent_id === b.id).slice(0, 4).map(err), ["DENIED", "DENIED", "DENIED", "DENIED"]);
  const denials = store.all<{ n: number }>("SELECT count(*) AS n FROM events WHERE run_id = ? AND kind = 'authz.denied'", runId)[0]!.n;
  assert.equal(denials, 4);
  assert.equal(summary.status, "completed");
});

test("killing a child cancels its running subtree; money returns leaf-up", async () => {
  const cfg = rootOnly([
    { calls: [{ name: "spawn", args: { objective: OBJ.a, grant: GRANT_A, budget: "3000000", model: M } }] },
    { calls: [{ name: "recv", args: { limit: 5 } }] },
    { calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 5000 } }] },
    { calls: [
      { name: "kill", args: { childId: "$last:spawn.agentId", reason: "change of plan" } },
      { name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 5000 } },
    ] },
    exit,
  ]);
  cfg.gateway.scripts[OBJ.a] = [
    { calls: [{ name: "spawn", args: { objective: OBJ.b, grant: GRANT_B, budget: "800000", model: M } }] },
    { calls: [{ name: "send", args: { to: "parent", body: "B started" } }], usage: { outputTokens: 100 } },
    { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 600000 } }] },
  ];
  cfg.gateway.scripts[OBJ.b] = [
    { calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 600000 } }], usage: { outputTokens: 50 } },
  ];
  const { summary } = await runInProcess(cfg);
  assert.equal(summary.status, "completed");
  assert.deepEqual(summary.agents.map((a) => a.status), ["succeeded", "cancelled", "cancelled"]);
  assert.match(summary.agents[2]!.reason ?? "", /ancestor/);
  assert.ok(summary.agents.slice(1).every((a) => a.accountClosed));
  assert.equal(summary.treeSpend, "15000", "A 100 tokens + B 50 tokens at 100 µUSD");
  assert.equal(summary.rootAvailable, "19985000");
  assert.deepEqual(summary.invariantViolations, []);
});

test("wait timeout returns a timeout result and lets the model decide", async () => {
  const cfg = rootOnly([
    { calls: [{ name: "spawn", args: { objective: OBJ.b, grant: GRANT_B, budget: "100000", model: M } }] },
    { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 30 } }] },
    { calls: [{ name: "kill", args: { childId: "$last:spawn.agentId", reason: "timed out" } }] },
    exit,
  ]);
  cfg.gateway.scripts[OBJ.b] = [
    { calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 600000 } }] },
  ];
  const { store, runId, summary } = await runInProcess(cfg);
  const w = calls(store, runId).find((c) => c.name === "wait" && c.agent_id === summary.rootId)!;
  assert.deepEqual(w.result.value, { kind: "timeout" });
  assert.equal(summary.rootStatus, "succeeded");
  assert.equal(summary.agents[1]!.status, "cancelled");
});

test("run agent cap (maxAgents) holds even when grants would allow more children", async () => {
  const deep = { ...GRANT_ROOT, maxDepthRemaining: 2 };
  const { store, runId } = await runInProcess(rootOnly(
    [
      { calls: [{ name: "spawn", args: { objective: OBJ.a, grant: { ...deep, maxDepthRemaining: 1 }, budget: "1000000", model: M } }] },
      { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 5000 } }] },
      exit,
    ],
    (c) => {
      c.policy = { ...c.policy, maxAgents: 3 };
      c.gateway.scripts[OBJ.a] = [
        { calls: [
          { name: "spawn", args: { objective: OBJ.b, grant: { ...deep, maySpawn: false, maxDepthRemaining: 0 }, budget: "1", model: M } },
          { name: "spawn", args: { objective: OBJ.b, grant: { ...deep, maySpawn: false, maxDepthRemaining: 0 }, budget: "1", model: M } },
        ] },
        exit,
      ];
      c.gateway.scripts[OBJ.b] = [exit];
    },
  ));
  const aCalls = calls(store, runId).filter((c) => c.name === "spawn" && c.turn_seq === 1 && c.tool_index < 2 && c.result.value === undefined);
  assert.equal(aCalls.length, 1);
  assert.equal(err(aCalls[0]!), "QUOTA_EXCEEDED");
});

test("one model change per turn; denied efforts are UNSUPPORTED", async () => {
  const { store, runId } = await runInProcess(rootOnly([
    { calls: [
      { name: "set_effort", args: { effort: "medium" } },
      { name: "set_model", args: { modelId: "fixture:small" } },
    ] },
    { calls: [{ name: "set_model", args: { modelId: "fixture:small", effort: "high" } }] },
    exit,
  ]));
  assert.deepEqual(calls(store, runId).slice(0, 3).map(err), [undefined, "QUOTA_EXCEEDED", "UNSUPPORTED"]);
});

test("exit cannot hand over an artifact the agent does not hold", async () => {
  const { store, runId, summary } = await runInProcess(rootOnly([
    { calls: [{ name: "exit", args: { summary: "x", artifacts: ["art_forged"] } }] },
    exit,
  ]));
  assert.equal(err(calls(store, runId)[0]!), "DENIED");
  assert.equal(summary.rootStatus, "succeeded");
});
