// The one agent loop (§5). Every agent — root or descendant — runs exactly this.
import type { Effort, ModelTurn, Reconciliation, TurnInput } from "../protocol/types.ts";
import { KernelError } from "../protocol/errors.ts";
import { parseMicro } from "../protocol/money.ts";
import { canonicalJson, checkJsonBounds, sha256 } from "../protocol/schema.ts";
import { event, newId } from "../store/db.ts";
import { release, reserve, settle } from "../ledger/ledger.ts";
import { appendContext, callId, inputTokensUpperBound, projectMessages } from "../context/context.ts";
import { recordResult } from "../mailbox/mailbox.ts";
import { chargeForUsage } from "../model/pricing.ts";
import { recordModelCall, taskFamilyOf, usageTokens } from "../economics/events.ts";
import { modelDenial, parseDeadline } from "./permissions.ts";
import { requestTerminal, setStatus } from "./lifecycle.ts";
import { dispatch, toolSpecs } from "./dispatcher.ts";
import { type EffectOutput, type EffectPlan, putArtifact } from "../execution/tools.ts";
import type { Result } from "../protocol/types.ts";
import { type AgentRow, type Ctx, type Lease, type SyscallRow, effectiveGrant, getAgent } from "./ctx.ts";

const BATCH_TAIL = new Set(["wait", "exit"]);

function baseCall(ctx: Ctx, a: AgentRow, input: TurnInput) {
  return {
    attemptId: input.attemptId, agentId: a.id, parentId: a.parent_id, taskFamily: taskFamilyOf(ctx.s, ctx.runId),
    modelId: input.model.modelId, effort: input.model.effort, priceVersion: input.priceVersion, turnSeq: a.turn_seq + 1,
  };
}

function reservedOf(ctx: Ctx, attemptId: string): number {
  return ctx.s.get<{ amount: number }>("SELECT amount FROM reservations WHERE id = ?", `res_${attemptId}`)?.amount ?? 0;
}

function holds(ctx: Ctx, lease: Lease): AgentRow | null {
  const a = getAgent(ctx.s, lease.agentId);
  return a.lease_fence === lease.fence && a.status === "running" ? a : null;
}

export function claim(ctx: Ctx, agentId: string, signal: AbortSignal): Lease | null {
  return ctx.s.tx(() => {
    const before = ctx.s.get<{ status_changed_at: number }>("SELECT status_changed_at FROM agents WHERE id = ?", agentId);
    const r = ctx.s.run(
      `UPDATE agents SET status = 'running', fence = fence + 1, lease_fence = fence + 1,
         state_version = state_version + 1, last_scheduled_at = ?
       WHERE id = ? AND status = 'runnable' AND lease_fence IS NULL`,
      ctx.now(), agentId,
    );
    if (r.changes !== 1) return null;
    const queueMs = Math.max(0, ctx.now() - (before?.status_changed_at ?? ctx.now()));
    return { agentId, fence: getAgent(ctx.s, agentId).fence, signal, queueMs };
  });
}

export function releaseLease(ctx: Ctx, lease: Lease): void {
  ctx.s.tx(() => {
    const a = getAgent(ctx.s, lease.agentId);
    if (a.lease_fence !== lease.fence) return;
    ctx.s.run("UPDATE agents SET lease_fence = NULL WHERE id = ?", a.id);
    if (a.status === "running") setStatus(ctx, getAgent(ctx.s, a.id), "runnable", "slice end");
  });
}

function hasPendingBatch(ctx: Ctx, agentId: string): boolean {
  return !!ctx.s.get("SELECT 1 AS x FROM syscalls WHERE agent_id = ? AND state = 'pending'", agentId);
}

/** Execute the persisted batch in order, one transaction per call. */
export async function resumeBatch(ctx: Ctx, lease: Lease): Promise<void> {
  for (;;) {
    const sc = ctx.s.get<SyscallRow>(
      "SELECT * FROM syscalls WHERE agent_id = ? AND state = 'pending' ORDER BY turn_seq, tool_index LIMIT 1", lease.agentId,
    );
    if (!sc) return;
    ctx.fault("before_syscall", getAgent(ctx.s, lease.agentId));
    let effect: { plan: EffectPlan; toolId: string } | null = null;
    const proceed = ctx.s.tx(() => {
      const a = holds(ctx, lease);
      if (!a) return false;
      const cur = ctx.s.get<SyscallRow>("SELECT * FROM syscalls WHERE id = ?", sc.id)!;
      if (cur.state !== "pending") return true;
      if (ctx.s.get("SELECT 1 AS x FROM tool_intents WHERE syscall_id = ?", cur.id)) {
        // An effect started earlier and its outcome was never recorded: never redo it automatically.
        markUnknownEffect(ctx, cur);
        return getAgent(ctx.s, a.id).status === "running";
      }
      const out = dispatch(ctx, a, cur);
      if (out.kind === "blocked") {
        ctx.s.run("UPDATE syscalls SET state = 'waiting' WHERE id = ?", cur.id);
        setStatus(ctx, getAgent(ctx.s, a.id), "waiting", "wait");
        return false;
      }
      if (out.kind === "effect") {
        ctx.s.run(
          "INSERT INTO tool_intents (syscall_id, run_id, agent_id, tool_id, worker, state, started_at) VALUES (?,?,?,?,?,'started',?)",
          cur.id, ctx.runId, a.id, out.toolId, out.plan.worker, ctx.now(),
        );
        event(ctx.s, ctx.runId, a.id, "tool.started", { toolId: out.toolId, worker: out.plan.worker }, cur.id);
        effect = { plan: out.plan, toolId: out.toolId };
        return true;
      }
      recordResult(ctx.s, cur, out.result);
      return getAgent(ctx.s, a.id).status === "running";
    });
    if (effect) {
      const { plan, toolId } = effect as { plan: EffectPlan; toolId: string };
      ctx.fault("before_effect", getAgent(ctx.s, lease.agentId));
      const started = ctx.now();
      const output = await runWatched(ctx, lease, plan);
      ctx.fault("after_effect", getAgent(ctx.s, lease.agentId));
      const cont = ctx.s.tx(() => {
        const cur = ctx.s.get<SyscallRow>("SELECT * FROM syscalls WHERE id = ?", sc.id)!;
        if (cur.state === "done") return false;
        const a = getAgent(ctx.s, lease.agentId);
        let result: Result<unknown>;
        if (output.ok) {
          const ids = (output.newArtifacts ?? []).map((x) => putArtifact(ctx, a, x.name, x.content));
          result = { ok: true, value: { status: output.status, summary: output.summary, ...(output.data !== undefined ? { data: output.data } : {}), ...(ids.length ? { artifacts: ids } : {}) } };
        } else {
          result = { ok: false, error: { code: output.code, message: output.message, retryable: output.code !== "DENIED" } };
        }
        recordResult(ctx.s, cur, result);
        ctx.s.run("UPDATE tool_intents SET state = 'done', finished_at = ? WHERE syscall_id = ?", ctx.now(), cur.id);
        event(ctx.s, ctx.runId, a.id, "tool.finished", { toolId, ok: result.ok, durationMs: ctx.now() - started }, cur.id);
        return !!holds(ctx, lease);
      });
      ctx.fault("after_syscall", getAgent(ctx.s, lease.agentId));
      if (!cont) return;
      continue;
    }
    ctx.fault("after_syscall", getAgent(ctx.s, lease.agentId));
    if (!proceed) return;
  }
}

export function markUnknownEffect(ctx: Ctx, sc: SyscallRow): void {
  recordResult(ctx.s, sc, {
    ok: false,
    error: { code: "UNAVAILABLE", message: "tool outcome unknown after an interruption; inspect the workspace before retrying", retryable: true },
  });
  ctx.s.run("UPDATE tool_intents SET state = 'unknown', finished_at = ? WHERE syscall_id = ?", ctx.now(), sc.id);
  event(ctx.s, ctx.runId, sc.agent_id, "tool.unknown", {}, sc.id);
}

/**
 * Run an effect while watching the agent's durable status, so a cancel written
 * by another process (CLI cancel) also stops the worker.
 */
async function runWatched(ctx: Ctx, lease: Lease, plan: EffectPlan): Promise<EffectOutput> {
  const ac = new AbortController();
  const onLease = () => ac.abort();
  lease.signal.addEventListener("abort", onLease);
  const timer = setInterval(() => {
    const row = ctx.s.get<{ status: string; lease_fence: number | null }>("SELECT status, lease_fence FROM agents WHERE id = ?", lease.agentId);
    if (!row || row.status !== "running" || row.lease_fence !== lease.fence) ac.abort();
  }, 200);
  try {
    if (lease.signal.aborted) ac.abort();
    return await plan.run(ac.signal);
  } catch (e) {
    return { ok: false, code: "UNAVAILABLE", message: `tool failed: ${(e as Error).message}` };
  } finally {
    clearInterval(timer);
    lease.signal.removeEventListener("abort", onLease);
  }
}

function failAgent(ctx: Ctx, agentId: string, reason: string): null {
  requestTerminal(ctx, agentId, "failed", reason);
  return null;
}

/** Build the frozen TurnInput, or terminate the agent if a limit forbids another turn. */
function prepareTurn(ctx: Ctx, lease: Lease): { input: TurnInput; agent: AgentRow } | null {
  return ctx.s.tx(() => {
    const a = holds(ctx, lease);
    if (!a) return null;
    const run = ctx.s.get<{ model_turns: number; spend_halted: number; deadline_at: number }>(
      "SELECT model_turns, spend_halted, deadline_at FROM runs WHERE id = ?", ctx.runId,
    )!;
    if (run.spend_halted) return failAgent(ctx, a.id, "run spending halted after a provider overrun");
    if (a.turn_seq >= ctx.policy.maxTurnsPerAgent) return failAgent(ctx, a.id, "QUOTA_EXCEEDED: turn limit");
    if (run.model_turns >= ctx.policy.maxModelTurnsPerRun) return failAgent(ctx, a.id, "QUOTA_EXCEEDED: run model-turn limit");
    const eff = effectiveGrant(ctx, a);
    if (ctx.now() > Math.min(parseDeadline(eff.deadlineAt), run.deadline_at)) return failAgent(ctx, a.id, "deadline passed");
    const prefs = { modelId: a.model_id, effort: a.effort as Effort, maxOutputTokens: a.max_output_tokens };
    const denial = modelDenial(prefs, eff, ctx.catalog);
    if (denial) return failAgent(ctx, a.id, `${denial.code}: ${denial.reason}`);
    const model = ctx.catalog.find((m) => m.id === prefs.modelId)!;
    const messages = projectMessages(ctx.s, a, eff);
    const tools = toolSpecs(eff);
    const ub = inputTokensUpperBound(messages, tools);
    if (ub + prefs.maxOutputTokens > model.maxContextTokens) {
      return failAgent(ctx, a.id, "context projection exceeds model window (compaction arrives after M0)");
    }
    const input: TurnInput = Object.freeze({
      attemptId: newId("att"),
      model: Object.freeze({ ...prefs }),
      messages: Object.freeze(messages),
      tools: Object.freeze(tools),
      inputTokensUpperBound: ub,
      priceVersion: model.priceVersion,
    });
    return { input, agent: a };
  });
}

function reserveAndRecordIntent(ctx: Ctx, lease: Lease, input: TurnInput, maxCharge: number): boolean {
  return ctx.s.tx(() => {
    const a = holds(ctx, lease);
    if (!a) return false;
    const resId = `res_${input.attemptId}`;
    try {
      reserve(ctx.s, a.account_id, maxCharge, resId, a.id, input.priceVersion);
    } catch (e) {
      if (e instanceof KernelError && e.code === "BUDGET_EXHAUSTED") {
        failAgent(ctx, a.id, e.message);
        return false;
      }
      throw e;
    }
    ctx.s.run(
      `INSERT INTO operation_intents (id, run_id, agent_id, kind, fence, turn_seq, reservation_id, state, model_id, effort, request_hash, created_at, updated_at)
       VALUES (?,?,?,'model_turn',?,?,?,'reserved',?,?,?,?,?)`,
      input.attemptId, ctx.runId, a.id, lease.fence, a.turn_seq + 1, resId, input.model.modelId, input.model.effort,
      sha256(canonicalJson(input)), ctx.now(), ctx.now(),
    );
    ctx.s.run("UPDATE runs SET model_turns = model_turns + 1 WHERE id = ?", ctx.runId);
    event(ctx.s, ctx.runId, a.id, "model.reserved", { attemptId: input.attemptId, maxCharge, model: input.model }, input.attemptId);
    return true;
  });
}

/** Last check before the request leaves: fence, cancellation and authorization. Persists may_have_started. */
function markDispatched(ctx: Ctx, lease: Lease, input: TurnInput): boolean {
  return ctx.s.tx(() => {
    const a = holds(ctx, lease);
    const denial = a ? modelDenial(input.model, effectiveGrant(ctx, a), ctx.catalog) : null;
    if (!a || denial) {
      release(ctx.s, `res_${input.attemptId}`);
      ctx.s.run("UPDATE operation_intents SET state = 'not_sent', updated_at = ? WHERE id = ?", ctx.now(), input.attemptId);
      const ag = getAgent(ctx.s, lease.agentId);
      recordModelCall(ctx.s, ctx.runId, {
        ...baseCall(ctx, ag, input), status: "released", reserved: reservedOf(ctx, input.attemptId), charge: 0, overrun: 0,
        ...usageTokens(null), queueMs: lease.queueMs, execMs: null, stop: null,
        failure: denial ? `${denial.code}: ${denial.reason}` : "lease lost before dispatch", source: "release",
      });
      return false;
    }
    ctx.s.run("UPDATE operation_intents SET state = 'may_have_started', updated_at = ? WHERE id = ?", ctx.now(), input.attemptId);
    return true;
  });
}

function settleAndCommitTurn(ctx: Ctx, lease: Lease, input: TurnInput, maxCharge: number, turn: ModelTurn, execMs: number): void {
  ctx.s.tx(() => {
    const model = ctx.catalog.find((m) => m.id === input.model.modelId)!;
    const charge = turn.usage ? chargeForUsage(model, turn.usage) : maxCharge;
    if (!turn.usage) event(ctx.s, ctx.runId, lease.agentId, "usage.unknown", { attemptId: input.attemptId, bookedAtUpperBound: maxCharge });
    const st = settle(ctx.s, `res_${input.attemptId}`, charge);
    ctx.s.run("UPDATE operation_intents SET state = 'completed', updated_at = ? WHERE id = ?", ctx.now(), input.attemptId);

    const a = holds(ctx, lease);
    const seq = (a?.turn_seq ?? getAgent(ctx.s, lease.agentId).turn_seq) + 1;
    const usable = turn.stop === "tool_calls" || turn.stop === "complete";
    const calls = usable ? turn.toolCalls : [];
    ctx.s.run(
      `INSERT INTO model_turns (attempt_id, agent_id, turn_seq, model_id, effort, stop, visible_text, tool_calls_json, usage_json, charge, committed, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      input.attemptId, lease.agentId, seq, input.model.modelId, input.model.effort, turn.stop, turn.visibleText,
      JSON.stringify(turn.toolCalls), turn.usage ? JSON.stringify(turn.usage) : null, charge, a ? 1 : 0, ctx.now(),
    );
    event(ctx.s, ctx.runId, lease.agentId, "model.settled", {
      attemptId: input.attemptId, charge, overrun: st.overrun, stop: turn.stop, calls: calls.length, committed: !!a,
    }, input.attemptId);
    recordModelCall(ctx.s, ctx.runId, {
      ...baseCall(ctx, getAgent(ctx.s, lease.agentId), input), turnSeq: seq,
      status: turn.usage ? "settled" : "settled_upper_bound", reserved: maxCharge, charge, overrun: st.overrun,
      ...usageTokens(turn.usage), queueMs: lease.queueMs, execMs, stop: turn.stop,
      failure: turn.stop === "provider_error" ? "provider_error" : null, source: "turn",
    });
    // Only the current fence may commit decisions; a late result is accounted but not applied.
    if (!a) return;

    ctx.s.run("UPDATE agents SET turn_seq = ? WHERE id = ?", seq, a.id);
    appendContext(ctx.s, a.id, "assistant", {
      role: "assistant",
      content: turn.visibleText,
      model: input.model.modelId,
      toolCalls: calls.map((c, i) => ({ id: callId(seq, i), name: c.name, args: (checkJsonBounds(c.args) ? null : c.args) as never })),
    }, `turn:${input.attemptId}`);

    if (calls.length === 0) {
      const np = a.no_progress + 1;
      ctx.s.run("UPDATE agents SET no_progress = ? WHERE id = ?", np, a.id);
      if (np >= 2) {
        failAgent(ctx, a.id, "no progress: consecutive turns without tool calls");
      } else {
        appendContext(ctx.s, a.id, "system", {
          role: "system",
          content: `kernel: the last turn${turn.stop === "length" ? " hit the output limit and" : ""} made no tool call. Act with tools; call exit when finished.`,
        }, "nudge");
      }
      return;
    }
    ctx.s.run("UPDATE agents SET no_progress = 0 WHERE id = ?", a.id);

    let reject: string | null = null;
    if (calls.length > ctx.policy.maxCallsPerTurn) reject = `too many calls in one turn (max ${ctx.policy.maxCallsPerTurn})`;
    const tails = calls.map((c, i) => (BATCH_TAIL.has(c.name) ? i : -1)).filter((i) => i >= 0);
    if (tails.length > 1 || (tails.length === 1 && tails[0] !== calls.length - 1)) {
      reject = "wait/exit must be the single last call of a turn; the whole batch was rejected";
    }
    calls.forEach((c, i) => {
      const bound = checkJsonBounds(c.args);
      const argsJson = bound ? "null" : canonicalJson(c.args ?? {});
      const sc: SyscallRow = {
        id: newId("sc"), run_id: ctx.runId, agent_id: a.id, turn_seq: seq, tool_index: i, call_id: callId(seq, i),
        name: c.name, args_json: argsJson, args_hash: sha256(argsJson), state: "pending", result_json: null,
      };
      ctx.s.run(
        `INSERT INTO syscalls (id, run_id, agent_id, turn_seq, tool_index, call_id, name, args_json, args_hash, state, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,'pending',?)`,
        sc.id, sc.run_id, sc.agent_id, sc.turn_seq, sc.tool_index, sc.call_id, sc.name, sc.args_json, sc.args_hash, ctx.now(),
      );
      if (reject) recordResult(ctx.s, sc, { ok: false, error: { code: "INVALID_ARGUMENT", message: reject, retryable: true } });
    });
    if (reject) event(ctx.s, ctx.runId, a.id, "batch.rejected", { reason: reject, turnSeq: seq });
  });
}

/** Apply a reconciliation answer to an attempt whose outcome was not observed. */
export function applyReconciliation(ctx: Ctx, attemptId: string, rec: Reconciliation, conservative: boolean): string {
  return ctx.s.tx(() => {
    const it = ctx.s.get<{ reservation_id: string; model_id: string; state: string; agent_id: string }>(
      "SELECT reservation_id, model_id, state, agent_id FROM operation_intents WHERE id = ?", attemptId,
    )!;
    if (!["may_have_started", "uncertain"].includes(it.state)) return it.state;
    const res = ctx.s.get<{ amount: number }>("SELECT amount FROM reservations WHERE id = ?", it.reservation_id)!;
    let next: string;
    if (rec.kind === "charged") {
      const model = ctx.catalog.find((m) => m.id === it.model_id)!;
      settle(ctx.s, it.reservation_id, chargeForUsage(model, rec.usage));
      next = "reconciled";
    } else if (rec.kind === "not_received") {
      release(ctx.s, it.reservation_id);
      next = "not_sent";
    } else if (conservative) {
      settle(ctx.s, it.reservation_id, res.amount);
      next = "reconciled";
    } else {
      next = "uncertain";
    }
    ctx.s.run("UPDATE operation_intents SET state = ?, updated_at = ?, detail_json = ? WHERE id = ?",
      next, ctx.now(), JSON.stringify({ reconciliation: rec.kind, conservative: conservative && rec.kind === "unknown" }), attemptId);
    event(ctx.s, ctx.runId, it.agent_id, "model.reconciled", { attemptId, result: rec.kind, state: next, conservative }, attemptId);
    const model = ctx.catalog.find((m) => m.id === it.model_id)!;
    const intent = ctx.s.get<{ turn_seq: number; effort: string | null }>("SELECT turn_seq, effort FROM operation_intents WHERE id = ?", attemptId)!;
    const charged = ctx.s.get<{ charged: number | null }>("SELECT charged FROM reservations WHERE id = ?", it.reservation_id)!.charged;
    const status = next === "uncertain" ? "held" : next === "not_sent" ? "released"
      : rec.kind === "charged" ? "settled" : "settled_upper_bound";
    const ag = getAgent(ctx.s, it.agent_id);
    recordModelCall(ctx.s, ctx.runId, {
      attemptId, agentId: ag.id, parentId: ag.parent_id, taskFamily: taskFamilyOf(ctx.s, ctx.runId), modelId: it.model_id,
      effort: intent.effort ?? "unknown",
      priceVersion: model.priceVersion, turnSeq: intent.turn_seq, status, reserved: res.amount,
      charge: status === "held" ? null : (charged ?? 0),
      overrun: Math.max(0, (charged ?? 0) - res.amount),
      ...usageTokens(rec.kind === "charged" ? rec.usage : null), queueMs: null, execMs: null, stop: null,
      failure: `response lost; reconciliation: ${rec.kind}`, source: "reconcile",
    });
    return next;
  });
}

export async function runSlice(ctx: Ctx, agentId: string): Promise<void> {
  const ac = new AbortController();
  const lease = claim(ctx, agentId, ac.signal);
  if (!lease) return;
  ctx.aborts.set(agentId, ac);
  try {
    if (hasPendingBatch(ctx, agentId)) {
      await resumeBatch(ctx, lease);
      return;
    }
    const prep = prepareTurn(ctx, lease);
    if (!prep) return;
    const { input, agent } = prep;
    const quote = await ctx.gateway.quote(input);
    const maxCharge = parseMicro(quote.maxCharge, "quote");
    if (!reserveAndRecordIntent(ctx, lease, input, maxCharge)) return;
    ctx.fault("after_reserve", agent);
    if (!markDispatched(ctx, lease, input)) return;
    ctx.fault("after_dispatch", agent);
    let turn: ModelTurn;
    const sentAt = ctx.now();
    try {
      turn = await ctx.gateway.turn(input, lease.signal);
    } catch (e) {
      const rec = await ctx.gateway.reconcile(input.attemptId);
      applyReconciliation(ctx, input.attemptId, rec, ctx.policy.uncertainCharge === "upper_bound");
      ctx.s.tx(() => {
        if (holds(ctx, lease)) failAgent(ctx, agentId, `UNAVAILABLE: provider error (${(e as Error).message})`);
      });
      return;
    }
    ctx.fault("before_settle", agent);
    settleAndCommitTurn(ctx, lease, input, maxCharge, turn, ctx.now() - sentAt);
    ctx.fault("after_settle", agent);
    await resumeBatch(ctx, lease);
  } catch (e) {
    ctx.s.tx(() => {
      event(ctx.s, ctx.runId, agentId, "slice.error", { message: (e as Error).message });
      requestTerminal(ctx, agentId, "failed", `internal error: ${(e as Error).message}`);
    });
  } finally {
    ctx.aborts.delete(agentId);
    releaseLease(ctx, lease);
  }
}
