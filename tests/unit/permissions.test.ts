import { test } from "node:test";
import assert from "node:assert/strict";
import { effective, modelDenial, rootViolations, subsetViolations } from "../../src/kernel/permissions.ts";
import { defaultPolicy } from "../../src/kernel/kernel.ts";
import { GRANT_A, GRANT_B, GRANT_ROOT, MODELS } from "../fixtures/e2e.ts";

test("fixture chain is a valid narrowing", () => {
  assert.deepEqual(subsetViolations(GRANT_A, GRANT_ROOT, { forSpawn: true }), []);
  assert.deepEqual(subsetViolations(GRANT_B, GRANT_A, { forSpawn: true }), []);
});

test("every widening is rejected", () => {
  const cases: [string, object][] = [
    ["tool", { toolIds: ["artifact.put", "net.fetch"] }],
    ["model", { modelIds: ["fixture:standard", "fixture:premium"] }],
    ["workspace", { workspace: [{ scopeId: "ws-other", access: "read" }] }],
    ["access", { workspace: [{ scopeId: "ws-root", access: "write" }] }],
    ["memory", { memory: "read" }],
    ["skill", { mayDraftSkill: true }],
    ["spawn", { maySpawn: true, maxDepthRemaining: 1 }],
    ["effort", { maxEffort: "high" }],
    ["depth", { maxDepthRemaining: 1 }],
    ["children", { maxDirectChildren: 3 }],
    ["output", { maxOutputTokens: 6001 }],
    ["deadline", { deadlineAt: "2100-01-01T00:00:00Z" }],
  ];
  const parent = { ...GRANT_A, workspace: [{ scopeId: "ws-root", access: "read" as const }] };
  assert.deepEqual(subsetViolations(GRANT_B, parent, { forSpawn: true }), []);
  for (const [name, patch] of cases) {
    const v = subsetViolations({ ...GRANT_B, ...patch }, parent, { forSpawn: true });
    assert.ok(v.length > 0, `${name} widening should be denied`);
  }
});

test("spawn must shrink depth; maySpawn needs depth", () => {
  assert.ok(subsetViolations({ ...GRANT_A, maxDepthRemaining: 2 }, GRANT_ROOT, { forSpawn: true }).length > 0);
  assert.ok(subsetViolations({ ...GRANT_B, maySpawn: true }, { ...GRANT_A }, { forSpawn: true }).length > 0);
});

test("policy narrows; root must fit inside policy", () => {
  const p = defaultPolicy(MODELS, { modelIds: ["fixture:standard"] });
  assert.deepEqual(effective(GRANT_ROOT, p).modelIds, ["fixture:standard"]);
  assert.ok(rootViolations(GRANT_ROOT, p).some((v) => v.includes("fixture:premium")));
  assert.ok(rootViolations({ ...GRANT_ROOT, maxDepthRemaining: 3 }, defaultPolicy(MODELS)).length > 0);
});

test("model capability mapping", () => {
  const eff = effective(GRANT_A, defaultPolicy(MODELS));
  assert.equal(modelDenial({ modelId: "fixture:standard", effort: "medium", maxOutputTokens: 5000 }, eff, MODELS), null);
  assert.equal(modelDenial({ modelId: "fixture:premium", effort: "medium", maxOutputTokens: 100 }, eff, MODELS)?.code, "DENIED");
  assert.equal(modelDenial({ modelId: "fixture:standard", effort: "high", maxOutputTokens: 100 }, eff, MODELS)?.code, "UNSUPPORTED");
  const rootEff = effective(GRANT_ROOT, defaultPolicy(MODELS));
  assert.equal(modelDenial({ modelId: "fixture:small", effort: "medium", maxOutputTokens: 100 }, rootEff, MODELS)?.code, "UNSUPPORTED");
  assert.equal(modelDenial({ modelId: "fixture:standard", effort: "low", maxOutputTokens: 7000 }, eff, MODELS)?.code, "DENIED");
});
