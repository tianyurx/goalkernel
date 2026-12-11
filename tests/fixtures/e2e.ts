// §11.1 fixture: Root (20 USD) → A (3 USD) → B (0.80 USD). Only A and B are
// billed: A 0.40 USD, B 0.25 USD (fixture:standard bills 100 microUSD per output
// token, 0 per input token). Expected root balance at the end: 19.35 USD.
import type { CatalogModel, GrantRequest } from "../../src/protocol/types.ts";
import type { FixtureRunConfig as RunConfig } from "../../src/kernel/kernel.ts";
import type { FixtureStep } from "../../src/model/fixture.ts";

export const OBJ = {
  root: "ROOT: deliver a touch-input patch for an original grid game (fixture)",
  a: "A: implement touch input; delegate patch generation to a sub-agent and verify it",
  b: "B: produce the touch-input patch artifact and send it to the parent",
};

const FAR = "2099-01-01T00:00:00Z";

export const MODELS: CatalogModel[] = [
  {
    id: "fixture:small", provider: "fixture", efforts: ["none", "low"], maxContextTokens: 200_000, maxOutputTokens: 4000,
    toolsSupported: true, priceVersion: "fx-2026-12", inputMicroUsdPerMTok: 0, outputMicroUsdPerMTok: 10_000_000,
  },
  {
    id: "fixture:standard", provider: "fixture", efforts: ["none", "low", "medium"], maxContextTokens: 200_000, maxOutputTokens: 8000,
    toolsSupported: true, priceVersion: "fx-2026-12", inputMicroUsdPerMTok: 0, outputMicroUsdPerMTok: 100_000_000,
    capabilityEvidence: [{ taskFamily: "fixture-patch", metric: "success_rate", value: 0.6, sampleCount: 20, benchmarkVersion: "fixture-synthetic-v0", observedAt: "2026-12-11T00:00:00Z", source: "benchmark" }],
  },
  {
    id: "fixture:premium", provider: "fixture", efforts: ["low", "medium", "high"], maxContextTokens: 200_000, maxOutputTokens: 8000,
    toolsSupported: true, priceVersion: "fx-2026-12", inputMicroUsdPerMTok: 0, outputMicroUsdPerMTok: 500_000_000,
    capabilityEvidence: [{ taskFamily: "fixture-patch", metric: "success_rate", value: 0.9, sampleCount: 20, benchmarkVersion: "fixture-synthetic-v0", observedAt: "2026-12-11T00:00:00Z", source: "benchmark" }],
  },
];

export const GRANT_ROOT: GrantRequest = {
  toolIds: ["artifact.put"], modelIds: ["fixture:small", "fixture:standard", "fixture:premium"],
  workspace: [{ scopeId: "ws-root", access: "write" }], memory: "none", mayDraftSkill: false, maySpawn: true,
  maxEffort: "high", maxDepthRemaining: 2, maxDirectChildren: 4, maxOutputTokens: 8000, deadlineAt: FAR,
};
export const GRANT_A: GrantRequest = {
  ...GRANT_ROOT, modelIds: ["fixture:standard"], maxEffort: "medium", maxDepthRemaining: 1, maxDirectChildren: 2, maxOutputTokens: 6000,
};
export const GRANT_B: GrantRequest = {
  ...GRANT_A, workspace: [{ scopeId: "ws-root", access: "read" }], maySpawn: false, maxDepthRemaining: 0, maxDirectChildren: 0,
};

const MODEL = { modelId: "fixture:standard", effort: "low", maxOutputTokens: 5000 } as const;

const rootSteps: FixtureStep[] = [
  { text: "Delegating to A.", calls: [{ name: "spawn", args: { objective: OBJ.a, grant: GRANT_A, budget: "3000000", model: MODEL } }] },
  { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 60000 } }] },
  { calls: [{ name: "recv", args: { limit: 10 } }] },
  { calls: [{ name: "exit", args: { summary: "Root: A delivered a verified touch-input patch.", artifacts: ["$last:recv.messages.0.artifacts.0"] } }] },
];

const aSteps: FixtureStep[] = [
  { calls: [{ name: "spawn", args: { objective: OBJ.b, grant: GRANT_B, budget: "800000", model: MODEL } }] },
  { calls: [{ name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 60000 } }] },
  { text: "Reviewing B's patch.", calls: [{ name: "recv", args: { limit: 10 } }], usage: { outputTokens: 4000 } },
  { calls: [{ name: "exit", args: { summary: "A: patch from B verified.", artifacts: ["$last:recv.messages.0.artifacts.0"] } }] },
];

const bSteps: FixtureStep[] = [
  {
    text: "Writing the patch.",
    calls: [{ name: "execute", args: { toolId: "artifact.put", input: { name: "touch-input.patch", content: "--- a/game.js\n+++ b/game.js\n+canvas.addEventListener('pointerdown', onTap);\n" } } }],
    usage: { outputTokens: 2500 },
  },
  {
    calls: [
      { name: "send", args: { to: "parent", body: "patch ready", artifacts: ["$last:execute.artifacts.0"] } },
      { name: "exit", args: { summary: "B: patch produced." } },
    ],
  },
];

/** Variant: B asks for a model its parent never granted; A then kills B. */
const bDeniedSteps: FixtureStep[] = [
  bSteps[0]!,
  { text: "This needs a stronger model.", calls: [{ name: "set_model", args: { modelId: "fixture:premium", effort: "high" } }] },
  {
    calls: [
      { name: "send", args: { to: "parent", body: "set_model(fixture:premium) was denied; requesting guidance" } },
      { name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 600000 } },
    ],
  },
];
const aKillSteps: FixtureStep[] = [
  aSteps[0]!,
  { calls: [{ name: "wait", args: { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 60000 } }] },
  { calls: [{ name: "recv", args: { limit: 10 } }], usage: { outputTokens: 4000 } },
  {
    calls: [
      { name: "kill", args: { childId: "$last:spawn.agentId", reason: "premium model is not authorised for this subtask" } },
      { name: "wait", args: { condition: { kind: "children", childIds: ["$last:spawn.agentId"], mode: "all" }, timeoutMs: 60000 } },
    ],
  },
  { calls: [{ name: "exit", args: { summary: "A: B cancelled after an unauthorised model request." } }] },
];
const rootDeniedSteps: FixtureStep[] = [
  rootSteps[0]!, rootSteps[1]!, rootSteps[2]!,
  { calls: [{ name: "exit", args: { summary: "Root: A finished; B was cancelled." } }] },
];

export type Variant = "main" | "denied-model" | "solo" | "escalate";

export function e2eConfig(variant: Variant, requestLog?: string): RunConfig {
  const scripts: Record<string, FixtureStep[]> =
    variant === "main" ? { [OBJ.root]: rootSteps, [OBJ.a]: aSteps, [OBJ.b]: bSteps }
    : variant === "denied-model" ? { [OBJ.root]: rootDeniedSteps, [OBJ.a]: aKillSteps, [OBJ.b]: bDeniedSteps }
    : variant === "solo" ? {
      [OBJ.root]: [
        { calls: [{ name: "execute", args: { toolId: "artifact.put", input: { name: "touch-input.patch", content: "solo patch" } } }] },
        { calls: [{ name: "exit", args: { summary: "Root did it alone.", artifacts: ["$last:execute.artifacts.0"] } }] },
      ],
    }
    : {
      // Initial-model invariance smoke: start on the small model, inspect the
      // catalog, escalate for the hard step, step back down, finish.
      [OBJ.root]: [
        { calls: [{ name: "list_models", args: {} }] },
        { calls: [{ name: "set_model", args: { modelId: "fixture:premium", effort: "high", maxOutputTokens: 4000 } }] },
        { calls: [{ name: "execute", args: { toolId: "artifact.put", input: { name: "touch-input.patch", content: "premium patch" } } }], usage: { outputTokens: 1000 } },
        { calls: [{ name: "set_model", args: { modelId: "fixture:small", effort: "low", maxOutputTokens: 2000 } }] },
        { calls: [{ name: "exit", args: { summary: "Escalated for the patch, stepped down to finish.", artifacts: ["$last:execute.artifacts.0"] } }] },
      ],
    };
  return structuredClone({
    run: {
      projectId: "demo-fixture",
      objective: OBJ.root,
      workspaceSnapshotId: "snap-fixture-0",
      requestedGrant: GRANT_ROOT,
      budget: "20000000",
      initialModel: variant === "escalate"
        ? { modelId: "fixture:small", effort: "low", maxOutputTokens: 2000 }
        : { modelId: "fixture:standard", effort: "low", maxOutputTokens: 5000 },
    },
    policy: { slots: 1 },
    models: MODELS,
    gateway: { kind: "fixture", scripts, ...(requestLog ? { requestLog } : {}), reconcile: "log" },
  } satisfies RunConfig);
}
