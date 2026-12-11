// Fake model gateway for M0 (§11). Stateless and deterministic: the script for
// an agent is chosen by its objective (first user message), and the step by the
// number of assistant turns already in the projected context. So a recovered
// run that rebuilds context from the DB asks for exactly the same step.
//
// Every request the "provider" accepts is appended to a durable JSONL log before
// the response returns. Tests use it to count requests per model; recovery uses
// it as the provider-side record for reconcile().
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import type {
  CatalogModel, GrantRequest, Json, ModelDescriptor, ModelGateway, ModelTurn, PriceQuote,
  Reconciliation, TurnInput, Usage,
} from "../protocol/types.ts";
import { formatMicro } from "../protocol/money.ts";
import { maxChargeFor } from "./pricing.ts";

export type FixtureCall = { name: string; args: unknown };
export type FixtureStep = {
  text?: string;
  calls?: FixtureCall[];
  usage?: { outputTokens?: number; reasoningTokens?: number };
  /** Simulate a provider that returns no usage record. */
  usageUnknown?: boolean;
};
export type FixtureConfig = {
  kind: "fixture";
  scripts: Record<string, FixtureStep[]>;
  requestLog?: string;
  /** "log": reconcile from the request log; "unknown": provider cannot say. */
  reconcile?: "log" | "unknown";
};

export type RequestLogEntry = {
  attemptId: string;
  modelId: string;
  effort: string;
  objective: string;
  step: number;
  usage: Usage | null;
};

type Msg = { role?: string; content?: unknown; name?: string };

function getPath(v: unknown, path: string[]): unknown {
  let cur = v;
  for (const k of path) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** `$last:<syscall>.<path>` / `$all:<syscall>.<path>` read successful tool results already in context. */
export function resolveTemplates(value: unknown, messages: readonly Msg[]): unknown {
  if (typeof value === "string") {
    const m = /^\$(last|all):([a-z_]+)((?:\.[A-Za-z0-9_]+)*)$/.exec(value);
    if (!m) return value;
    const [, which, tool, rest] = m;
    const path = rest ? rest.slice(1).split(".") : [];
    const results = messages
      .filter((x) => x.role === "tool" && x.name === tool)
      .map((x) => x.content as { ok?: boolean; value?: unknown })
      .filter((c) => c && c.ok === true)
      .map((c) => getPath(c.value, path));
    return which === "all" ? results : (results[results.length - 1] ?? null);
  }
  if (Array.isArray(value)) return value.map((v) => resolveTemplates(v, messages));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveTemplates(v, messages)]));
  }
  return value;
}

export class FixtureGateway implements ModelGateway {
  private readonly catalog: CatalogModel[];
  private readonly cfg: FixtureConfig;

  constructor(catalog: CatalogModel[], cfg: FixtureConfig) {
    this.catalog = catalog;
    this.cfg = cfg;
  }

  private model(id: string): CatalogModel {
    const m = this.catalog.find((x) => x.id === id);
    if (!m) throw new Error(`fixture provider: unknown model ${id}`);
    return m;
  }

  async listAuthorized(grant: GrantRequest): Promise<ModelDescriptor[]> {
    return this.catalog.filter((m) => grant.modelIds.includes(m.id));
  }

  async quote(input: TurnInput): Promise<PriceQuote> {
    const m = this.model(input.model.modelId);
    return { maxCharge: formatMicro(maxChargeFor(m, input)), priceVersion: m.priceVersion };
  }

  async turn(input: TurnInput, signal: AbortSignal): Promise<ModelTurn> {
    if (signal.aborted) throw new Error("aborted before send");
    const m = this.model(input.model.modelId);
    if (m.priceVersion !== input.priceVersion) throw new Error("price version mismatch");
    const messages = input.messages as Msg[];
    const objective = String(messages.find((x) => x.role === "user")?.content ?? "");
    const script = this.cfg.scripts[objective] ?? this.cfg.scripts["*"] ?? [];
    const step = messages.filter((x) => x.role === "assistant").length;
    const s: FixtureStep = script[step] ?? { text: "(fixture script exhausted)" };

    const inputBytes = Buffer.byteLength(JSON.stringify(input.messages));
    let outputTokens = s.usage?.outputTokens ?? 0;
    let calls = (s.calls ?? []).map((c, i) => ({
      providerCallId: `fx_${step}_${i}`,
      name: c.name,
      args: resolveTemplates(c.args, messages),
    }));
    let stop: ModelTurn["stop"] = calls.length ? "tool_calls" : "complete";
    if (outputTokens > input.model.maxOutputTokens) {
      outputTokens = input.model.maxOutputTokens;
      calls = [];
      stop = "length";
    }
    const usage: Usage | null = s.usageUnknown ? null : {
      inputTokens: Math.min(input.inputTokensUpperBound, Math.ceil(inputBytes / 4)),
      outputTokens,
      ...(s.usage?.reasoningTokens ? { billedReasoningTokens: s.usage.reasoningTokens } : {}),
      providerRequestId: `fxreq_${input.attemptId}`,
      priceVersion: m.priceVersion,
    };
    if (this.cfg.requestLog) {
      const entry: RequestLogEntry = { attemptId: input.attemptId, modelId: m.id, effort: input.model.effort, objective, step, usage };
      appendFileSync(this.cfg.requestLog, JSON.stringify(entry) + "\n");
    }
    return { visibleText: s.text ?? "", toolCalls: calls, stop, usage };
  }

  async reconcile(attemptId: string): Promise<Reconciliation> {
    if (this.cfg.reconcile === "unknown") return { kind: "unknown" };
    const log = this.cfg.requestLog;
    if (!log) return { kind: "unknown" };
    if (!existsSync(log)) return { kind: "not_received" };
    for (const line of readFileSync(log, "utf8").split("\n")) {
      if (!line) continue;
      const e = JSON.parse(line) as RequestLogEntry;
      if (e.attemptId === attemptId) return e.usage ? { kind: "charged", usage: e.usage } : { kind: "unknown" };
    }
    return { kind: "not_received" };
  }
}

export function readRequestLog(path: string): RequestLogEntry[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as RequestLogEntry);
}

export type { Json };
