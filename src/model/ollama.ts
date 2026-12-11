// Local models through Ollama's /api/chat (tool calling). Cash price is 0 µUSD
// per token, but every call still goes through quote → reserve → settle and is
// logged with tokens and wall time, so local and paid routes are comparable.
//
// The request log (JSONL, written when the provider answers) is the provider-side
// record used by reconcile(); a call the log does not show was either never
// received or died with the kernel, and costs nothing either way.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import type {
  CatalogModel, GrantRequest, Json, ModelDescriptor, ModelGateway, ModelTurn, PriceQuote,
  Reconciliation, ToolCall, TurnInput, Usage,
} from "../protocol/types.ts";
import { formatMicro } from "../protocol/money.ts";
import { maxChargeFor } from "./pricing.ts";

export type OllamaConfig = {
  kind: "ollama";
  baseUrl?: string;
  requestLog?: string;
  /** Per-call wall-clock limit. */
  timeoutMs?: number;
  temperature?: number;
  seed?: number;
  /** Context window requested from the runtime (capped by the catalog entry). */
  numCtx?: number;
  /** Repair common local-model call shapes before the kernel validates them
   * (a granted tool called by its own name; input sent as a JSON string).
   * The kernel still checks every call; this only changes the envelope. */
  adaptCalls?: boolean;
};

const TOOL_ID = /^[a-z][a-z0-9]*(\.[a-z0-9]+)+$/;

/** Returns the repaired call and whether anything was changed. */
export function adaptCall(name: string, args: unknown, offered: readonly string[]): { name: string; args: unknown; adapted: boolean } {
  const parse = (v: unknown) => { if (typeof v !== "string") return v; try { const o = JSON.parse(v); return o && typeof o === "object" ? o : v; } catch { return v; } };
  let adapted = false;
  if (!offered.includes(name) && offered.includes("execute") && TOOL_ID.test(name)) {
    let input = parse(args) as Record<string, unknown>;
    if (input && typeof input === "object" && Object.keys(input).length === 1 && "input" in input) input = parse(input.input) as Record<string, unknown>;
    return { name: "execute", args: { toolId: name, input }, adapted: true };
  }
  if (name === "execute" && args && typeof args === "object" && typeof (args as { input?: unknown }).input === "string") {
    const input = parse((args as { input: string }).input);
    if (typeof input === "object") { args = { ...(args as object), input }; adapted = true; }
  }
  return { name, args, adapted };
}

export type OllamaLogEntry = {
  attemptId: string; modelId: string; effort: string; usage: Usage | null;
  wallMs: number; loadMs: number; doneReason: string | null; toolCalls: number; adaptedCalls?: number; at: string;
};

type Msg = { role?: string; content?: unknown; name?: string; toolCalls?: { id: string; name: string; args: unknown }[] };

export function toOllamaMessages(messages: readonly Json[]): unknown[] {
  return (messages as Msg[]).map((m) => {
    if (m.role === "assistant") {
      return {
        role: "assistant",
        content: typeof m.content === "string" ? m.content : "",
        ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.args ?? {} } })) } : {}),
      };
    }
    if (m.role === "tool") return { role: "tool", tool_name: m.name, content: JSON.stringify(m.content) };
    return { role: m.role, content: typeof m.content === "string" ? m.content : JSON.stringify(m.content) };
  });
}

export function toOllamaTools(tools: TurnInput["tools"]): unknown[] {
  return tools.map((t) => {
    const { description, ...parameters } = t.inputSchema as { description?: string } & Record<string, unknown>;
    return { type: "function", function: { name: t.name, description: description ?? "", parameters } };
  });
}

function postJson(url: string, body: unknown, timeoutMs: number, signal: AbortSignal): Promise<string> {
  return new Promise((ok, no) => {
    const u = new URL(url);
    const data = Buffer.from(JSON.stringify(body));
    const req = httpRequest({ hostname: u.hostname, port: u.port, path: u.pathname, method: "POST", headers: { "content-type": "application/json", "content-length": data.length } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        clearTimeout(timer); signal.removeEventListener("abort", onAbort);
        const s = Buffer.concat(chunks).toString("utf8");
        (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300 ? ok(s) : no(new Error(`ollama ${res.statusCode}: ${s.slice(0, 300)}`));
      });
      res.on("error", no);
    });
    const onAbort = () => req.destroy(new Error("aborted"));
    const timer = setTimeout(() => req.destroy(new Error(`ollama call exceeded ${timeoutMs} ms`)), timeoutMs);
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort);
    req.on("error", (e) => { clearTimeout(timer); signal.removeEventListener("abort", onAbort); no(e); });
    req.end(data);
  });
}

export class OllamaGateway implements ModelGateway {
  private readonly catalog: CatalogModel[];
  private readonly cfg: OllamaConfig;

  constructor(catalog: CatalogModel[], cfg: OllamaConfig) {
    this.catalog = catalog;
    this.cfg = cfg;
  }

  private model(id: string): CatalogModel {
    const m = this.catalog.find((x) => x.id === id);
    if (!m) throw new Error(`ollama: model ${id} is not in the catalog`);
    return m;
  }

  /** Catalog ids are "ollama:<tag>". */
  static tag(id: string): string {
    return id.replace(/^ollama:/, "");
  }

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
    const effort = input.model.effort;
    const body = {
      model: OllamaGateway.tag(m.id),
      stream: false,
      think: effort === "none" ? false : /gpt/.test(m.id) ? effort : true,
      options: {
        temperature: this.cfg.temperature ?? 0.2,
        seed: this.cfg.seed ?? 7,
        num_ctx: Math.min(this.cfg.numCtx ?? 32_768, m.maxContextTokens),
        num_predict: input.model.maxOutputTokens,
      },
      messages: toOllamaMessages(input.messages),
      tools: toOllamaTools(input.tools),
    };
    const t0 = Date.now();
    // node:http rather than fetch: fetch (undici) aborts after 300 s without response
    // headers, and a busy local model can take longer than that to answer.
    const text = await postJson(`${this.cfg.baseUrl ?? "http://127.0.0.1:11434"}/api/chat`, body, this.cfg.timeoutMs ?? 15 * 60_000, signal);
    const res = { json: async () => JSON.parse(text) as unknown };
    const d = await res.json() as {
      message?: { content?: string; thinking?: string; tool_calls?: { id?: string; function: { name: string; arguments: unknown } }[] };
      done_reason?: string; prompt_eval_count?: number; eval_count?: number; load_duration?: number;
    };
    let adaptedCalls = 0;
    const calls: ToolCall[] = (d.message?.tool_calls ?? []).map((c, i) => {
      let args = c.function.arguments;
      if (typeof args === "string") { try { args = JSON.parse(args); } catch { /* leave as string; dispatcher rejects */ } }
      let name = c.function.name;
      if (this.cfg.adaptCalls) {
        const r = adaptCall(name, args, input.tools.map((t) => t.name));
        if (r.adapted) { adaptedCalls++; name = r.name; args = r.args; }
      }
      return { providerCallId: c.id ?? `ol_${input.attemptId}_${i}`, name, args };
    });
    const usage: Usage = {
      inputTokens: d.prompt_eval_count ?? 0,
      outputTokens: d.eval_count ?? 0,
      providerRequestId: `ollama_${input.attemptId}`,
      priceVersion: m.priceVersion,
    };
    const stop: ModelTurn["stop"] = d.done_reason === "length" ? "length" : calls.length ? "tool_calls" : "complete";
    if (this.cfg.requestLog) {
      const e: OllamaLogEntry = {
        attemptId: input.attemptId, modelId: m.id, effort, usage, wallMs: Date.now() - t0,
        loadMs: Math.round((d.load_duration ?? 0) / 1e6), doneReason: d.done_reason ?? null, toolCalls: calls.length, adaptedCalls, at: new Date().toISOString(),
      };
      appendFileSync(this.cfg.requestLog, JSON.stringify(e) + "\n");
    }
    return { visibleText: d.message?.content ?? "", toolCalls: stop === "length" ? [] : calls, stop, usage };
  }

  async reconcile(attemptId: string): Promise<Reconciliation> {
    const log = this.cfg.requestLog;
    if (!log || !existsSync(log)) return { kind: "not_received" };
    for (const line of readFileSync(log, "utf8").split("\n")) {
      if (!line) continue;
      const e = JSON.parse(line) as OllamaLogEntry;
      if (e.attemptId === attemptId && e.usage) return { kind: "charged", usage: e.usage };
    }
    return { kind: "not_received" };
  }
}

export function readOllamaLog(path: string): OllamaLogEntry[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as OllamaLogEntry);
}
