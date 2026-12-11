// Economic observation events (DESIGN v1.2 §8.3). One `econ.model_call` per
// observed state of a model attempt, one `econ.tool_call` per syscall result.
// Metrics are rebuilt from these plus the ledger; models never write them.
import { event, type Store } from "../store/db.ts";
import type { Usage } from "../protocol/types.ts";

export type ModelCallStatus = "settled" | "settled_upper_bound" | "released" | "held";

export type ModelCallEvent = {
  attemptId: string;
  agentId: string;
  parentId: string | null;
  taskFamily: string;
  modelId: string;
  effort: string;
  priceVersion: string;
  turnSeq: number;
  status: ModelCallStatus;
  reserved: number;
  /** Booked charge in microUSD; null while held (unknown). */
  charge: number | null;
  overrun: number;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  cacheReadTokens: null;
  cacheWriteTokens: null;
  queueMs: number | null;
  execMs: number | null;
  stop: string | null;
  failure: string | null;
  source: "turn" | "reconcile" | "release";
};

export function usageTokens(u: Usage | null) {
  return {
    inputTokens: u ? u.inputTokens : null,
    outputTokens: u ? u.outputTokens : null,
    reasoningTokens: u ? (u.billedReasoningTokens ?? 0) : null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
  };
}

export function recordModelCall(s: Store, runId: string, e: ModelCallEvent): void {
  event(s, runId, e.agentId, "econ.model_call", e as unknown as Record<string, unknown>, e.attemptId);
}

export function taskFamilyOf(s: Store, runId: string): string {
  const r = s.get<{ config_json: string }>("SELECT config_json FROM runs WHERE id = ?", runId);
  const cfg = r ? (JSON.parse(r.config_json) as { taskFamily?: string }) : {};
  return cfg.taskFamily ?? "unspecified";
}
