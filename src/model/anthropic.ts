// Claude models through the Messages API (official SDK). Same contract as the
// Ollama gateway: quote → reserve → settle in the kernel, a provider-side request
// log for reconcile(), and token/wall-time records for the cost ledger.
//
// Paid calls are fenced twice: the kernel's run budget, and a host-wide cap
// (GOALKERNEL_PAID_CAP_USD, default 0 = refuse every paid call). The cap is
// checked against the worst-case charge before the request is sent and against
// the host-wide spend log, so parallel runs cannot overrun it together.
import Anthropic from "@anthropic-ai/sdk";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type {
  CatalogModel, GrantRequest, Json, ModelDescriptor, ModelGateway, ModelTurn, PriceQuote,
  Reconciliation, ToolCall, TurnInput, Usage,
} from "../protocol/types.ts";
import { formatMicro } from "../protocol/money.ts";
import { chargeForUsage, maxChargeFor } from "./pricing.ts";
import type { OllamaConfig } from "./ollama.ts";
import type { ClaudeCodeConfig } from "./claude-code.ts";

export type RouterConfig = { kind: "router"; ollama: OllamaConfig; anthropic?: AnthropicConfig; claudeCode?: ClaudeCodeConfig };

export type AnthropicConfig = {
  kind: "anthropic";
  requestLog?: string;
  timeoutMs?: number;
};

export const PAID_SPEND_LOG = resolve(import.meta.dirname, "../../.goalkernel/paid-spend.jsonl");

export function paidCapMicro(): number {
  const v = Number(process.env.GOALKERNEL_PAID_CAP_USD ?? "0");
  return Number.isFinite(v) && v > 0 ? Math.floor(v * 1e6) : 0;
}

export function paidSpentMicro(): number {
  if (!existsSync(PAID_SPEND_LOG)) return 0;
  let n = 0;
  for (const l of readFileSync(PAID_SPEND_LOG, "utf8").split("\n")) if (l) n += (JSON.parse(l) as { micro: number }).micro;
  return n;
}

/** Host-wide reservation: holds a lock file while checking and recording a pending reservation. */
function withSpendLock<T>(fn: () => T): T {
  const lock = PAID_SPEND_LOG + ".lock";
  mkdirSync(dirname(lock), { recursive: true });
  const until = Date.now() + 10_000;
  for (;;) {
    try { closeSync(openSync(lock, "wx")); break; } catch {
      if (Date.now() > until) throw new Error("paid-spend lock busy");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { return fn(); } finally { try { unlinkSync(lock); } catch { /* gone */ } }
}

export type AnthropicLogEntry = {
  attemptId: string; modelId: string; effort: string; usage: Usage | null; wallMs: number;
  stopReason: string | null; toolCalls: number; micro: number; at: string;
};

type Msg = { role?: string; content?: unknown; name?: string; toolCallId?: string; toolCalls?: { id: string; name: string; args: unknown }[] };

const safeId = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);

/** Kernel context → Messages API. First system message is the system prompt; later kernel notes become user text. */
export function toAnthropic(messages: readonly Json[]): { system: string; messages: Anthropic.MessageParam[] } {
  const out: Anthropic.MessageParam[] = [];
  const systems: string[] = [];
  const pushUser = (block: Anthropic.ContentBlockParam) => {
    const last = out[out.length - 1];
    if (last && last.role === "user" && Array.isArray(last.content)) (last.content as Anthropic.ContentBlockParam[]).push(block);
    else out.push({ role: "user", content: [block] });
  };
  for (const m of messages as Msg[]) {
    const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
    if (m.role === "system") {
      if (!out.length) systems.push(text); else pushUser({ type: "text", text: `[kernel] ${text}` });
    } else if (m.role === "assistant") {
      const blocks: Anthropic.ContentBlockParam[] = [];
      if (typeof m.content === "string" && m.content.trim()) blocks.push({ type: "text", text: m.content });
      for (const c of m.toolCalls ?? []) blocks.push({ type: "tool_use", id: safeId(c.id), name: c.name, input: (c.args ?? {}) as Record<string, unknown> });
      out.push({ role: "assistant", content: blocks.length ? blocks : [{ type: "text", text: "(no output)" }] });
    } else if (m.role === "tool") {
      pushUser({ type: "tool_result", tool_use_id: safeId(m.toolCallId ?? ""), content: JSON.stringify(m.content) });
    } else {
      pushUser({ type: "text", text });
    }
  }
  if (!out.length || out[0]!.role !== "user") out.unshift({ role: "user", content: [{ type: "text", text: "(start)" }] });
  return { system: systems.join("\n\n"), messages: out };
}

export class AnthropicGateway implements ModelGateway {
  private readonly catalog: CatalogModel[];
  private readonly cfg: AnthropicConfig;
  private client: Anthropic | null = null;

  constructor(catalog: CatalogModel[], cfg: AnthropicConfig) {
    this.catalog = catalog;
    this.cfg = cfg;
  }

  private model(id: string): CatalogModel {
    const m = this.catalog.find((x) => x.id === id);
    if (!m) throw new Error(`anthropic: model ${id} is not in the catalog`);
    return m;
  }

  /** Catalog ids are "anthropic:<model id>". */
  static apiId(id: string): string { return id.replace(/^anthropic:/, ""); }

  async listAuthorized(grant: GrantRequest): Promise<ModelDescriptor[]> {
    return this.catalog.filter((m) => grant.modelIds.includes(m.id));
  }

  async quote(input: TurnInput): Promise<PriceQuote> {
    const m = this.model(input.model.modelId);
    return { maxCharge: formatMicro(maxChargeFor(m, input)), priceVersion: m.priceVersion };
  }

  async turn(input: TurnInput, signal: AbortSignal): Promise<ModelTurn> {
    const m = this.model(input.model.modelId);
    if (m.priceVersion !== input.priceVersion) throw new Error("price version mismatch");
    const worst = maxChargeFor(m, input);
    const cap = paidCapMicro();
    // Reserve the worst case host-wide; settle to the actual charge afterwards.
    withSpendLock(() => {
      const spent = paidSpentMicro();
      if (worst > 0 && spent + worst > cap) throw new Error(`paid cap: spent ${spent} + worst case ${worst} µUSD exceeds cap ${cap} µUSD (GOALKERNEL_PAID_CAP_USD)`);
      appendFileSync(PAID_SPEND_LOG, JSON.stringify({ attemptId: input.attemptId, kind: "reserve", micro: worst, at: new Date().toISOString() }) + "\n");
    });
    let actual = worst;
    const t0 = Date.now();
    try {
      this.client ??= new Anthropic({ timeout: this.cfg.timeoutMs ?? 10 * 60_000, maxRetries: 2 });
      const { system, messages } = toAnthropic(input.messages);
      const tools: Anthropic.Tool[] = input.tools.map((t) => {
        const { description, ...schema } = t.inputSchema as { description?: string } & Record<string, unknown>;
        return { name: t.name, description: description ?? "", input_schema: schema as Anthropic.Tool.InputSchema };
      });
      // Effort "none" = thinking off (thinking blocks are not kept in kernel context).
      const effort = input.model.effort;
      const params = {
        model: AnthropicGateway.apiId(m.id),
        max_tokens: input.model.maxOutputTokens,
        ...(system ? { system } : {}),
        messages, tools,
        thinking: { type: "disabled" as const },
        ...(effort !== "none" ? { output_config: { effort: effort as "low" | "medium" | "high" } } : {}),
      };
      const msg = await this.client.messages.stream(params as Anthropic.MessageStreamParams, { signal }).finalMessage();
      const calls: ToolCall[] = [];
      let text = "";
      for (const b of msg.content) {
        if (b.type === "text") text += b.text;
        else if (b.type === "tool_use") calls.push({ providerCallId: b.id, name: b.name, args: b.input });
      }
      const usage: Usage = {
        inputTokens: msg.usage.input_tokens + (msg.usage.cache_creation_input_tokens ?? 0) + (msg.usage.cache_read_input_tokens ?? 0),
        outputTokens: msg.usage.output_tokens,
        providerRequestId: msg.id,
        priceVersion: m.priceVersion,
      };
      actual = chargeForUsage(m, usage);
      // Haiku 5.5 long-prompt tier: prompts over 100K tokens bill at 5x (both directions).
      if (/haiku-5-5/.test(m.id) && usage.inputTokens > 100_000) actual *= 5;
      const stop: ModelTurn["stop"] = msg.stop_reason === "max_tokens" ? "length" : calls.length ? "tool_calls" : "complete";
      if (this.cfg.requestLog) {
        const e: AnthropicLogEntry = { attemptId: input.attemptId, modelId: m.id, effort, usage, wallMs: Date.now() - t0, stopReason: msg.stop_reason, toolCalls: calls.length, micro: actual, at: new Date().toISOString() };
        appendFileSync(this.cfg.requestLog, JSON.stringify(e) + "\n");
      }
      return { visibleText: text, toolCalls: stop === "length" ? [] : calls, stop, usage };
    } catch (e) {
      // A request that failed before the provider answered is not charged by the provider;
      // keep the worst case only when we cannot tell (aborted mid-stream).
      if (!(e instanceof Anthropic.APIUserAbortError) && e instanceof Anthropic.APIError) actual = 0;
      throw e;
    } finally {
      withSpendLock(() => appendFileSync(PAID_SPEND_LOG, JSON.stringify({ attemptId: input.attemptId, kind: "settle", micro: actual - worst, at: new Date().toISOString() }) + "\n"));
    }
  }

  async reconcile(attemptId: string): Promise<Reconciliation> {
    const log = this.cfg.requestLog;
    if (!log || !existsSync(log)) return { kind: "not_received" };
    for (const line of readFileSync(log, "utf8").split("\n")) {
      if (!line) continue;
      const e = JSON.parse(line) as AnthropicLogEntry;
      if (e.attemptId === attemptId && e.usage) return { kind: "charged", usage: e.usage };
    }
    return { kind: "not_received" };
  }
}

/** Routes each call to the gateway that owns the model id's prefix. */
export class RouterGateway implements ModelGateway {
  private readonly routes: { prefix: string; gw: ModelGateway }[];
  constructor(routes: { prefix: string; gw: ModelGateway }[]) { this.routes = routes; }
  private pick(id: string): ModelGateway {
    const r = this.routes.find((x) => id.startsWith(x.prefix));
    if (!r) throw new Error(`no gateway for model ${id}`);
    return r.gw;
  }
  async listAuthorized(grant: GrantRequest): Promise<ModelDescriptor[]> {
    return (await Promise.all(this.routes.map((r) => r.gw.listAuthorized(grant)))).flat()
      .filter((m, i, a) => a.findIndex((x) => x.id === m.id) === i && this.routes.some((r) => m.id.startsWith(r.prefix)));
  }
  quote(input: TurnInput): Promise<PriceQuote> { return this.pick(input.model.modelId).quote(input); }
  turn(input: TurnInput, signal: AbortSignal): Promise<ModelTurn> { return this.pick(input.model.modelId).turn(input, signal); }
  async reconcile(attemptId: string): Promise<Reconciliation> {
    for (const r of this.routes) { const x = await r.gw.reconcile(attemptId); if (x.kind !== "not_received") return x; }
    return { kind: "not_received" };
  }
}

