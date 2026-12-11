// Claude models through the locally installed Claude Code CLI in headless mode
// (`claude -p`), using the operator's own Claude login. No credential is read or
// copied by GoalKernel: the CLI authenticates itself.
//
// Each kernel turn is one stateless `claude -p` call: built-in tools off, MCP and
// settings off, an empty working directory, and a JSON schema that makes the
// model answer with {text, toolCalls[]}. The kernel validates every call as usual.
//
// Billing: subscription usage, not per-token cash. The CLI still reports a
// list-price equivalent, which is logged and fenced by a host-wide cap
// (GOALKERNEL_SUB_CAP_USD, list-price USD, default 10) so experiments cannot
// exhaust the operator's plan limits.
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type {
  CatalogModel, GrantRequest, Json, ModelDescriptor, ModelGateway, ModelTurn, PriceQuote,
  Reconciliation, ToolCall, TurnInput, Usage,
} from "../protocol/types.ts";
import { formatMicro } from "../protocol/money.ts";
import { maxChargeFor } from "./pricing.ts";

export type ClaudeCodeConfig = { kind: "claude-code"; requestLog?: string; timeoutMs?: number; bin?: string };

export const SUB_SPEND_LOG = resolve(import.meta.dirname, "../../.goalkernel/subscription-spend.jsonl");

/** Host-wide subscription cap, list-price USD. A local file (one number) overrides the env var, so the
 * owner can change the cap for runs already in progress: every new call re-reads it. Default 10. */
export const SUB_CAP_FILE = resolve(import.meta.dirname, "../../.goalkernel/sub-cap-usd");

export function subCapMicro(): number {
  const fromFile = existsSync(SUB_CAP_FILE) ? readFileSync(SUB_CAP_FILE, "utf8").trim() : "";
  const v = Number(fromFile || (process.env.GOALKERNEL_SUB_CAP_USD ?? "10"));
  return Number.isFinite(v) && v > 0 ? Math.floor(v * 1e6) : 0;
}

export function subSpentMicro(): number {
  if (!existsSync(SUB_SPEND_LOG)) return 0;
  let n = 0;
  for (const l of readFileSync(SUB_SPEND_LOG, "utf8").split("\n")) if (l) n += (JSON.parse(l) as { micro: number }).micro;
  return n;
}

function withLock<T>(file: string, fn: () => T): T {
  const lock = file + ".lock";
  mkdirSync(dirname(lock), { recursive: true });
  const until = Date.now() + 10_000;
  for (;;) {
    try { closeSync(openSync(lock, "wx")); break; } catch {
      if (Date.now() > until) throw new Error("spend lock busy");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { return fn(); } finally { try { unlinkSync(lock); } catch { /* gone */ } }
}

export type ClaudeCodeLogEntry = {
  attemptId: string; modelId: string; effort: string; usage: Usage | null; wallMs: number;
  listMicro: number; toolCalls: number; stopReason: string | null; at: string;
};

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["toolCalls"],
  properties: {
    text: { type: "string", description: "Short progress note (optional)." },
    toolCalls: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "args"], properties: { name: { type: "string" }, args: { type: "object" } } } },
  },
};

type Msg = { role?: string; content?: unknown; name?: string; toolCallId?: string; toolCalls?: { id: string; name: string; args: unknown }[] };

/** System prompt (trusted kernel header + tool list) and the transcript as plain text. */
export function renderTurn(messages: readonly Json[], tools: TurnInput["tools"]): { system: string; transcript: string } {
  const sys: string[] = [];
  const parts: string[] = [];
  for (const m of messages as Msg[]) {
    const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
    if (m.role === "system" && !parts.length) sys.push(text);
    else if (m.role === "assistant") {
      const calls = (m.toolCalls ?? []).map((c) => `CALL ${c.id} ${c.name} ${JSON.stringify(c.args ?? {})}`).join("\n");
      parts.push(`### YOU (earlier turn)\n${typeof m.content === "string" && m.content ? m.content + "\n" : ""}${calls}`);
    } else if (m.role === "tool") parts.push(`### RESULT of ${m.toolCallId} ${m.name}\n${text}`);
    else if (m.role === "system") parts.push(`### KERNEL NOTE\n${text}`);
    else parts.push(`### USER\n${text}`);
  }
  const toolList = tools.map((t) => `- ${t.name}: ${JSON.stringify(t.inputSchema)}`).join("\n");
  const system = `${sys.join("\n\n")}\n\n=== FUNCTION CALLING ===\nYou act only by returning toolCalls (name + args object) in the structured output. ` +
    `Available functions and their JSON input schemas:\n${toolList}\nReturn one or more calls per turn; results arrive in the next turn.`;
  return { system, transcript: parts.join("\n\n") + "\n\n### NOW\nReturn your next tool call(s)." };
}

export class ClaudeCodeGateway implements ModelGateway {
  private readonly catalog: CatalogModel[];
  private readonly cfg: ClaudeCodeConfig;

  constructor(catalog: CatalogModel[], cfg: ClaudeCodeConfig) {
    this.catalog = catalog;
    this.cfg = cfg;
  }

  private model(id: string): CatalogModel {
    const m = this.catalog.find((x) => x.id === id);
    if (!m) throw new Error(`claude-code: model ${id} is not in the catalog`);
    return m;
  }

  /** Catalog ids are "cc:<model alias or id>". */
  static alias(id: string): string { return id.replace(/^cc:/, ""); }

  async listAuthorized(grant: GrantRequest): Promise<ModelDescriptor[]> {
    return this.catalog.filter((m) => grant.modelIds.includes(m.id));
  }

  /** Cash quote is 0 (subscription); the list-price fence is applied in turn(). */
  async quote(input: TurnInput): Promise<PriceQuote> {
    const m = this.model(input.model.modelId);
    return { maxCharge: formatMicro(maxChargeFor(m, input)), priceVersion: m.priceVersion };
  }

  async turn(input: TurnInput, signal: AbortSignal): Promise<ModelTurn> {
    const m = this.model(input.model.modelId);
    if (m.priceVersion !== input.priceVersion) throw new Error("price version mismatch");
    // List-price fence (µUSD per token = $ per MTok): worst case for this turn.
    const alias = ClaudeCodeGateway.alias(m.id);
    const [listIn, listOut] = /opus/.test(alias) ? [4, 20] : /sonnet/.test(alias) ? [2, 10] : [0.1, 0.5];
    const worst = Math.ceil(input.inputTokensUpperBound * listIn + input.model.maxOutputTokens * listOut);
    withLock(SUB_SPEND_LOG, () => {
      const spent = subSpentMicro();
      if (spent + worst > subCapMicro()) throw new Error(`subscription cap: used ${spent} + worst ${worst} list-µUSD exceeds GOALKERNEL_SUB_CAP_USD`);
    });
    const { system, transcript } = renderTurn(input.messages, input.tools);
    const cwd = mkdtempSync(join(tmpdir(), "ak-cc-"));
    const t0 = Date.now();
    try {
      const args = ["-p", "--model", ClaudeCodeGateway.alias(m.id), "--output-format", "json", "--tools", "",
        "--no-session-persistence", "--strict-mcp-config", "--setting-sources", "", "--system-prompt", system,
        "--json-schema", JSON.stringify(SCHEMA)];
      // There is no thinking-off switch in the CLI: "none" maps to the lowest effort.
      args.push("--effort", input.model.effort === "none" ? "low" : input.model.effort);
      const out = await new Promise<string>((ok, no) => {
        const p = spawn(this.cfg.bin ?? "claude", args, {
          cwd, stdio: ["pipe", "pipe", "pipe"],
          env: { ...process.env, CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(input.model.maxOutputTokens) },
        });
        let so = "", se = "";
        const kill = () => p.kill("SIGTERM");
        const timer = setTimeout(kill, this.cfg.timeoutMs ?? 10 * 60_000);
        signal.addEventListener("abort", kill);
        p.stdout.on("data", (d: Buffer) => { so += d.toString(); });
        p.stderr.on("data", (d: Buffer) => { if (se.length < 2000) se += d.toString(); });
        p.on("error", no);
        p.on("close", (code) => {
          clearTimeout(timer); signal.removeEventListener("abort", kill);
          if (signal.aborted) return no(new Error("aborted"));
          code === 0 || so ? ok(so) : no(new Error(`claude -p exited ${code}: ${se.slice(0, 300)}`));
        });
        p.stdin.end(transcript);
      });
      const d = JSON.parse(out) as {
        is_error?: boolean; subtype?: string; result?: string; total_cost_usd?: number;
        structured_output?: { text?: string; toolCalls?: { name: string; args: unknown }[] };
        modelUsage?: Record<string, { inputTokens: number; outputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens: number }>;
      };
      const mu = Object.values(d.modelUsage ?? {});
      // An output-cap overrun is a length stop (the agent sees it and can retry smaller), not a provider failure.
      const lengthStop = !!d.is_error && /exceeded the \d+ output token maximum/.test(String(d.result ?? ""));
      if (d.is_error && !lengthStop) throw new Error(`claude -p error: ${d.subtype} ${String(d.result ?? "").slice(0, 300)}`);
      const usage: Usage = {
        inputTokens: mu.reduce((a, x) => a + x.inputTokens + x.cacheReadInputTokens + x.cacheCreationInputTokens, 0),
        outputTokens: mu.reduce((a, x) => a + x.outputTokens, 0),
        providerRequestId: `cc_${input.attemptId}`,
        priceVersion: m.priceVersion,
      };
      const listMicro = Math.round((d.total_cost_usd ?? 0) * 1e6);
      withLock(SUB_SPEND_LOG, () => appendFileSync(SUB_SPEND_LOG, JSON.stringify({ attemptId: input.attemptId, micro: listMicro, at: new Date().toISOString() }) + "\n"));
      const so = d.structured_output ?? { toolCalls: [] };
      const calls: ToolCall[] = (so.toolCalls ?? []).map((c, i) => ({ providerCallId: `cc_${input.attemptId}_${i}`, name: c.name, args: c.args }));
      const stop: ModelTurn["stop"] = lengthStop ? "length" : calls.length ? "tool_calls" : "complete";
      if (this.cfg.requestLog) {
        const e: ClaudeCodeLogEntry = { attemptId: input.attemptId, modelId: m.id, effort: input.model.effort, usage, wallMs: Date.now() - t0, listMicro, toolCalls: calls.length, stopReason: d.subtype ?? null, at: new Date().toISOString() };
        appendFileSync(this.cfg.requestLog, JSON.stringify(e) + "\n");
      }
      return { visibleText: so.text ?? "", toolCalls: lengthStop ? [] : calls, stop, usage };
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }

  async reconcile(attemptId: string): Promise<Reconciliation> {
    const log = this.cfg.requestLog;
    if (!log || !existsSync(log)) return { kind: "not_received" };
    for (const line of readFileSync(log, "utf8").split("\n")) {
      if (!line) continue;
      const e = JSON.parse(line) as ClaudeCodeLogEntry;
      if (e.attemptId === attemptId && e.usage) return { kind: "charged", usage: e.usage };
    }
    return { kind: "not_received" };
  }
}
