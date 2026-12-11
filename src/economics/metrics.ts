// ExecutionMetrics (DESIGN v1.2 §8.3, §11.3). Rebuilt from the append-only
// ledger and events only. Duplicate event rows are harmless: model calls are
// keyed by attemptId (latest final observation wins) and tool calls by syscall.
import type { Store } from "../store/db.ts";
import { formatMicro } from "../protocol/money.ts";
import type { ModelCallEvent } from "./events.ts";

export type ExecutionMetrics = {
  scope: "self" | "subtree" | "run";
  agentIds: string[];
  confirmedCharge: string;
  /** Same figure recomputed from the ledger; must equal confirmedCharge. */
  ledgerCharge: string;
  unsettledReserved: string;
  conservativeUpperBound: string;
  overrun: string;
  tokens: {
    input: number; output: number; reasoning: number;
    cacheRead: null; cacheWrite: null;
    /** Attempts whose usage the provider did not report. */
    unknownAttempts: number;
  };
  wallClockMs: number;
  queueMsTotal: number;
  modelCalls: number;
  heldModelCalls: number;
  toolCalls: number;
  failedToolCalls: number;
  retries: number;
  delegations: number;
  maxDepth: number;
  acceptance: { agentId: string; status: string; evidence: string[] }[];
  duplicateEventsIgnored: number;
  discrepancies: string[];
};

type Ev = { seq: number; agent_id: string | null; kind: string; cause_id: string | null; data_json: string; at: number };

function subtree(s: Store, runId: string, rootId: string): string[] {
  const out = [rootId];
  for (let i = 0; i < out.length; i++) {
    for (const c of s.all<{ id: string }>("SELECT id FROM agents WHERE run_id = ? AND parent_id = ?", runId, out[i]!)) out.push(c.id);
  }
  return out;
}

export function computeMetrics(s: Store, runId: string, opts: { scope?: "self" | "subtree" | "run"; agentId?: string } = {}): ExecutionMetrics {
  const scope = opts.scope ?? "run";
  const run = s.get<{ root_agent_id: string; created_at: number; finished_at: number | null }>(
    "SELECT root_agent_id, created_at, finished_at FROM runs WHERE id = ?", runId,
  )!;
  const anchor = opts.agentId ?? run.root_agent_id;
  const ids = scope === "self" ? [anchor] : subtree(s, runId, scope === "run" ? run.root_agent_id : anchor);
  const inScope = new Set(ids);

  const events = s.all<Ev>(
    "SELECT seq, agent_id, kind, cause_id, data_json, at FROM events WHERE run_id = ? AND kind IN ('econ.model_call','syscall.done') ORDER BY seq",
    runId,
  ).filter((e) => e.agent_id && inScope.has(e.agent_id));

  let duplicates = 0;
  const calls = new Map<string, ModelCallEvent>();
  const seenRaw = new Set<string>();
  const tools = new Map<string, { ok: boolean; name: string }>();
  for (const e of events) {
    const raw = `${e.kind}|${e.cause_id}|${e.data_json}`;
    if (seenRaw.has(raw)) { duplicates++; continue; }
    seenRaw.add(raw);
    const d = JSON.parse(e.data_json);
    if (e.kind === "econ.model_call") {
      const prev = calls.get(d.attemptId);
      // A held observation never overrides a final one.
      if (!prev || prev.status === "held" || d.status !== "held") calls.set(d.attemptId, d as ModelCallEvent);
    } else if (e.cause_id) {
      if (tools.has(e.cause_id)) { duplicates++; continue; }
      tools.set(e.cause_id, { ok: !!d.ok, name: String(d.name) });
    }
  }

  let confirmed = 0, overrun = 0, held = 0, input = 0, output = 0, reasoning = 0, unknown = 0, queue = 0;
  const perTurn = new Map<string, number>();
  for (const c of calls.values()) {
    if (c.status === "held") { held++; continue; }
    confirmed += c.charge ?? 0;
    overrun += c.overrun;
    if (c.status === "released") continue;
    if (c.inputTokens === null) unknown++;
    else { input += c.inputTokens; output += c.outputTokens ?? 0; reasoning += c.reasoningTokens ?? 0; }
    queue += c.queueMs ?? 0;
    const k = `${c.agentId}#${c.turnSeq}`;
    perTurn.set(k, (perTurn.get(k) ?? 0) + 1);
  }
  const retries = [...perTurn.values()].reduce((t, n) => t + (n - 1), 0);

  const placeholders = ids.map(() => "?").join(",");
  const accounts = s.all<{ id: string }>(`SELECT account_id AS id FROM agents WHERE id IN (${placeholders})`, ...ids).map((a) => a.id);
  const ap = accounts.map(() => "?").join(",");
  const ledger = s.get<{ t: number | null }>(
    `SELECT sum(amount) AS t FROM ledger_entries WHERE account_id IN (${ap}) AND kind IN ('settle','overrun')`, ...accounts,
  )?.t ?? 0;
  const reserved = s.get<{ t: number | null }>(
    `SELECT sum(amount) AS t FROM reservations WHERE account_id IN (${ap}) AND state = 'held'`, ...accounts,
  )?.t ?? 0;
  const agents = s.all<{ id: string; depth: number; status: string; exit_artifacts: string | null; parent_id: string | null }>(
    `SELECT id, depth, status, exit_artifacts, parent_id FROM agents WHERE id IN (${placeholders}) ORDER BY created_seq`, ...ids,
  );
  const delegations = agents.filter((a) => a.parent_id && inScope.has(a.parent_id)).length;
  const toolList = [...tools.values()];

  const discrepancies: string[] = [];
  if (ledger !== confirmed) discrepancies.push(`events charge ${confirmed} != ledger charge ${ledger}`);
  const heldFromEvents = [...calls.values()].filter((c) => c.status === "held").reduce((t, c) => t + c.reserved, 0);
  if (heldFromEvents > reserved) discrepancies.push(`held attempts ${heldFromEvents} exceed held reservations ${reserved}`);

  return {
    scope,
    agentIds: ids,
    confirmedCharge: formatMicro(confirmed),
    ledgerCharge: formatMicro(ledger),
    unsettledReserved: formatMicro(reserved),
    conservativeUpperBound: formatMicro(confirmed + reserved),
    overrun: formatMicro(overrun),
    tokens: { input, output, reasoning, cacheRead: null, cacheWrite: null, unknownAttempts: unknown },
    wallClockMs: (run.finished_at ?? Date.now()) - run.created_at,
    queueMsTotal: queue,
    modelCalls: calls.size - held,
    heldModelCalls: held,
    toolCalls: toolList.length,
    failedToolCalls: toolList.filter((t) => !t.ok).length,
    retries,
    delegations,
    maxDepth: Math.max(...agents.map((a) => a.depth)) - Math.min(...agents.map((a) => a.depth)),
    acceptance: agents.filter((a) => a.id === anchor || scope !== "self").slice(0, 1).map((a) => ({
      agentId: a.id, status: a.status, evidence: a.exit_artifacts ? (JSON.parse(a.exit_artifacts) as string[]) : [],
    })),
    duplicateEventsIgnored: duplicates,
    discrepancies,
  };
}
