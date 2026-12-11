// DESIGN v1.2 §11.2 (M0): one agent id moves from a low- to a high-capability
// fixture with identity, original objective, grant and budget unchanged; the
// high-capability child then delegates recursively. Original objective,
// failure evidence, tool history and artifacts stay available under authorization.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { calls, runInProcess } from "../helpers/inproc.ts";
import { e2eConfig, GRANT_ROOT, OBJ } from "../fixtures/e2e.ts";
import { readRequestLog } from "../../src/model/fixture.ts";
import { projectMessages } from "../../src/context/context.ts";
import { effectiveGrant, getAgent } from "../../src/kernel/ctx.ts";
import { tmp } from "../helpers/cli.ts";

const C = "C: premium child that reviews and delegates";
const G = "G: grandchild that writes the file";

test("same agent id escalates small → premium; premium child delegates; evidence and history survive", async () => {
  const dir = tmp();
  const log = join(dir, "req.jsonl");
  const cfg = e2eConfig("solo", log);
  cfg.run.initialModel = { modelId: "fixture:small", effort: "low", maxOutputTokens: 2000 };
  const grantC = { ...GRANT_ROOT, modelIds: ["fixture:premium", "fixture:standard"], maxDepthRemaining: 1, maxDirectChildren: 1 };
  const grantG = { ...grantC, modelIds: ["fixture:standard"], maxEffort: "low" as const, maySpawn: false, maxDepthRemaining: 0, maxDirectChildren: 0 };
  cfg.gateway.scripts = {
    [OBJ.root]: [
      // Small model tries something it is not allowed to do: the failure is evidence for the next turn.
      { calls: [{ name: "execute", args: { toolId: "files.read", input: { path: "game.js" } } }] },
      { calls: [{ name: "set_model", args: { modelId: "fixture:premium", effort: "high", maxOutputTokens: 4000 } }] },
      { calls: [{ name: "spawn", args: { objective: C, grant: grantC, budget: "2000000", model: { modelId: "fixture:premium", effort: "medium", maxOutputTokens: 2000 } } }], usage: { outputTokens: 200 } },
      { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 10000 } }] },
      { calls: [{ name: "recv", args: { limit: 10 } }] },
      { calls: [{ name: "exit", args: { summary: "escalated, delegated, verified", artifacts: ["$last:recv.messages.0.artifacts.0"] } }] },
    ],
    [C]: [
      { calls: [{ name: "spawn", args: { objective: G, grant: grantG, budget: "500000", model: { modelId: "fixture:standard", effort: "low", maxOutputTokens: 1000 } } }] },
      { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 10000 } }] },
      { calls: [{ name: "recv", args: { limit: 10 } }] },
      { calls: [{ name: "exit", args: { summary: "C: reviewed G's file", artifacts: ["$last:recv.messages.0.artifacts.0"] } }] },
    ],
    [G]: [
      { calls: [{ name: "execute", args: { toolId: "artifact.put", input: { name: "touch.patch", content: "+onTap" } } }] },
      { calls: [{ name: "exit", args: { summary: "G: wrote patch", artifacts: ["$last:execute.artifacts.0"] } }] },
    ],
  };
  const { store, runId, kernel, summary: s } = await runInProcess(cfg);
  assert.equal(s.status, "completed");
  assert.deepEqual(s.agents.map((a) => a.status), ["succeeded", "succeeded", "succeeded"]);
  assert.deepEqual(s.agents.map((a) => a.depth), [0, 1, 2]);
  assert.deepEqual(s.invariantViolations, []);

  // One identity across the switch.
  const root = s.agents[0]!;
  const setModel = store.all<{ agent_id: string; data_json: string }>("SELECT agent_id, data_json FROM events WHERE run_id = ? AND kind = 'model.set'", runId);
  assert.equal(setModel.length, 1);
  assert.equal(setModel[0]!.agent_id, root.id);
  const rootReqs = readRequestLog(log).filter((r) => r.objective === OBJ.root);
  assert.deepEqual(rootReqs.map((r) => r.modelId), ["fixture:small", "fixture:small", "fixture:premium", "fixture:premium", "fixture:premium", "fixture:premium"]);
  const rootRow = getAgent(store, root.id);
  assert.equal(rootRow.objective, OBJ.root);
  const grants = store.all<{ id: string }>("SELECT id FROM grants WHERE run_id = ? AND parent_grant_id IS NULL", runId);
  assert.equal(grants.length, 1);
  assert.equal(rootRow.grant_id, grants[0]!.id, "grant unchanged by the switch");
  assert.equal(root.funded, "20000000", "budget unchanged by the switch");
  assert.equal(rootRow.model_id, "fixture:premium");

  // The premium turn saw the small model's failure and the full tool history.
  const ctx = kernel.ctx(runId);
  const msgs = projectMessages(store, rootRow, effectiveGrant(ctx, rootRow)) as { role: string; name?: string; content: any }[];
  const firstTool = msgs.find((m) => m.role === "tool");
  assert.equal(firstTool?.name, "execute");
  assert.equal(firstTool?.content.error.code, "DENIED");
  const assistant = msgs.filter((m) => m.role === "assistant").map((m: any) => m.model);
  assert.deepEqual(assistant, ["fixture:small", "fixture:small", "fixture:premium", "fixture:premium", "fixture:premium", "fixture:premium"]);

  // Every descendant sees the immutable original objective next to its local one.
  const g = getAgent(store, s.agents[2]!.id);
  const header = JSON.parse(String((projectMessages(store, g, effectiveGrant(ctx, g))[0] as { content: string }).content.split("\n")[1]));
  assert.equal(header.originalObjective, OBJ.root);
  assert.equal(header.localObjective, G);

  // G's artifact reached the root through C.
  const art = calls(store, runId).find((c) => c.name === "execute" && c.agent_id === g.id)!.result.value.artifacts[0];
  assert.deepEqual(JSON.parse(rootRow.exit_artifacts!), [art]);
});

test("initialModel may be omitted: the deployment default starts the run, later choice is unrestricted", async () => {
  const cfg = e2eConfig("escalate");
  delete cfg.run.initialModel;
  cfg.policy = { ...cfg.policy, defaultInitialModel: { modelId: "fixture:small", effort: "low", maxOutputTokens: 2000 } };
  const { store, runId, summary: s } = await runInProcess(cfg);
  assert.equal(s.rootStatus, "succeeded");
  const created = JSON.parse(store.get<{ data_json: string }>("SELECT data_json FROM events WHERE run_id = ? AND kind = 'run.created'", runId)!.data_json);
  assert.equal(created.initialModelSource, "deployment-default");
  assert.equal(created.initialModel.modelId, "fixture:small");
});
