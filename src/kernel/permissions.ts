// Authorization, DESIGN.md §7.1:
//   effective = rootGrant ∩ ancestorGrants ∩ agentGrant ∩ currentDeploymentPolicy
// A child grant is only stored after it was proven to be a subset of the
// parent's effective grant, so the stored grant ∩ policy is the effective grant.
// Anything not matched by a rule is denied.
import type {
  CatalogModel, DeploymentPolicy, Effort, GrantRequest, ModelPrefs,
} from "../protocol/types.ts";

export const EFFORTS: readonly Effort[] = ["none", "low", "medium", "high"];
const MEMORY = ["none", "read", "write"] as const;
const ACCESS = ["read", "write"] as const;

export function effortRank(e: Effort): number {
  return EFFORTS.indexOf(e);
}

export function parseDeadline(s: string): number {
  const t = Date.parse(s);
  if (!Number.isFinite(t)) throw new Error("bad deadline");
  return t;
}

/** Violations that make `child` NOT a subset of `parent`. For spawn, depth must also shrink. */
export function subsetViolations(child: GrantRequest, parent: GrantRequest, opts: { forSpawn: boolean }): string[] {
  const v: string[] = [];
  for (const t of child.toolIds) if (!parent.toolIds.includes(t)) v.push(`tool ${t} not held`);
  for (const m of child.modelIds) if (!parent.modelIds.includes(m)) v.push(`model ${m} not held`);
  for (const w of child.workspace) {
    const p = parent.workspace.find((x) => x.scopeId === w.scopeId);
    if (!p) v.push(`workspace ${w.scopeId} not held`);
    else if (ACCESS.indexOf(w.access) > ACCESS.indexOf(p.access)) v.push(`workspace ${w.scopeId} access ${w.access} exceeds ${p.access}`);
  }
  if (MEMORY.indexOf(child.memory) > MEMORY.indexOf(parent.memory)) v.push(`memory ${child.memory} exceeds ${parent.memory}`);
  if (child.mayDraftSkill && !parent.mayDraftSkill) v.push("mayDraftSkill not held");
  if (child.maySpawn && !parent.maySpawn) v.push("maySpawn not held");
  if (effortRank(child.maxEffort) > effortRank(parent.maxEffort)) v.push(`maxEffort ${child.maxEffort} exceeds ${parent.maxEffort}`);
  const depthCap = opts.forSpawn ? parent.maxDepthRemaining - 1 : parent.maxDepthRemaining;
  if (child.maxDepthRemaining > depthCap) v.push(`maxDepthRemaining ${child.maxDepthRemaining} exceeds ${depthCap}`);
  if (child.maxDirectChildren > parent.maxDirectChildren) v.push(`maxDirectChildren exceeds ${parent.maxDirectChildren}`);
  if (child.maxOutputTokens > parent.maxOutputTokens) v.push(`maxOutputTokens exceeds ${parent.maxOutputTokens}`);
  if (parseDeadline(child.deadlineAt) > parseDeadline(parent.deadlineAt)) v.push("deadlineAt later than parent's");
  if (child.maySpawn && child.maxDepthRemaining < 1) v.push("maySpawn requires maxDepthRemaining >= 1");
  return v;
}

/** Root grant check at the trusted entry: the request must fit inside deployment policy. */
export function rootViolations(g: GrantRequest, p: DeploymentPolicy): string[] {
  const v: string[] = [];
  for (const t of g.toolIds) if (!p.toolIds.includes(t)) v.push(`tool ${t} not allowed by policy`);
  for (const m of g.modelIds) if (!p.modelIds.includes(m)) v.push(`model ${m} not allowed by policy`);
  if (g.maxDepthRemaining > p.maxDepth) v.push(`maxDepthRemaining exceeds policy maxDepth ${p.maxDepth}`);
  if (g.maySpawn && g.maxDepthRemaining < 1) v.push("maySpawn requires maxDepthRemaining >= 1");
  return v;
}

/** grant ∩ current policy. Policy can only narrow. */
export function effective(g: GrantRequest, p: DeploymentPolicy): GrantRequest {
  return {
    ...g,
    toolIds: g.toolIds.filter((t) => p.toolIds.includes(t)),
    modelIds: g.modelIds.filter((m) => p.modelIds.includes(m)),
    maxDepthRemaining: Math.min(g.maxDepthRemaining, p.maxDepth),
  };
}

/** Validate a model choice against the effective grant and catalog. Returns a denial reason or null. */
export function modelDenial(
  prefs: ModelPrefs, eff: GrantRequest, catalog: readonly CatalogModel[],
): { code: "DENIED" | "UNSUPPORTED" | "INVALID_ARGUMENT"; reason: string } | null {
  if (!eff.modelIds.includes(prefs.modelId)) return { code: "DENIED", reason: `model ${prefs.modelId} is not granted` };
  const m = catalog.find((x) => x.id === prefs.modelId);
  if (!m) return { code: "DENIED", reason: `model ${prefs.modelId} is not in the catalog` };
  if (!m.toolsSupported) return { code: "UNSUPPORTED", reason: `model ${m.id} does not support tool calls` };
  if (!m.efforts.includes(prefs.effort)) return { code: "UNSUPPORTED", reason: `model ${m.id} does not support effort ${prefs.effort}` };
  if (effortRank(prefs.effort) > effortRank(eff.maxEffort)) return { code: "DENIED", reason: `effort ${prefs.effort} exceeds granted ${eff.maxEffort}` };
  if (prefs.maxOutputTokens > eff.maxOutputTokens) return { code: "DENIED", reason: `maxOutputTokens exceeds granted ${eff.maxOutputTokens}` };
  if (prefs.maxOutputTokens > m.maxOutputTokens) return { code: "INVALID_ARGUMENT", reason: `maxOutputTokens exceeds model limit ${m.maxOutputTokens}` };
  return null;
}
