// Mail, wait and wake-up (§4 step 5, §4.1). Wait records and wake decisions are
// written in the same transaction; timers are only hints, the database decides.
import { fail } from "../protocol/errors.ts";
import type { Result, WaitInput, WaitResult, Status } from "../protocol/types.ts";
import { isTerminal } from "../protocol/types.ts";
import { type Store, event, newId } from "../store/db.ts";
import { appendContext } from "../context/context.ts";
import { type AgentRow, type Ctx, type SyscallRow, getAgent } from "../kernel/ctx.ts";
import { grantArtifact, hasArtifactAccess } from "../execution/tools.ts";

export type MailRow = {
  id: string; seq: number; from_agent_id: string | null; kind: "mail" | "exit"; body: string; artifacts_json: string;
};

/** Record a syscall's single logical result and project it into the caller's context. */
export function recordResult(s: Store, sc: SyscallRow, result: Result<unknown>): void {
  const r = s.run(
    "UPDATE syscalls SET state = 'done', result_json = ?, done_at = ? WHERE id = ? AND state != 'done'",
    JSON.stringify(result), Date.now(), sc.id,
  );
  if (r.changes !== 1) fail("CONFLICT", `syscall ${sc.id} already has a result`);
  let toolId: string | undefined;
  if (sc.name === "execute") {
    try { toolId = String((JSON.parse(sc.args_json) as { toolId?: unknown }).toolId); } catch { /* bounded-out args */ }
  }
  event(s, sc.run_id, sc.agent_id, "syscall.done", {
    name: sc.name, ...(toolId ? { toolId } : {}), ok: result.ok, error: result.ok ? null : result.error.code,
    turnSeq: sc.turn_seq, toolIndex: sc.tool_index,
  }, sc.id);
  appendContext(s, sc.agent_id, "tool", {
    role: "tool",
    toolCallId: sc.call_id,
    name: sc.name,
    content: result as never,
  }, `syscall:${sc.id}`);
}

export function deliver(
  ctx: Ctx,
  m: { to: string; from: string | null; kind: "mail" | "exit"; body: string; artifacts: string[]; key: string },
): { messageId: string; seq: number } {
  const s = ctx.s;
  const existing = s.get<{ id: string; seq: number }>("SELECT id, seq FROM mailbox WHERE idempotency_key = ?", m.key);
  if (existing) return { messageId: existing.id, seq: existing.seq };
  const to = getAgent(s, m.to);
  if (isTerminal(to.status)) fail("DENIED", "recipient is terminal");
  if (Buffer.byteLength(m.body) > ctx.policy.maxMailBodyBytes) fail("QUOTA_EXCEEDED", "message body too large");
  const count = s.get<{ n: number }>("SELECT count(*) AS n FROM mailbox WHERE to_agent_id = ?", to.id)?.n ?? 0;
  if (count >= ctx.policy.maxMailboxMessages) fail("QUOTA_EXCEEDED", "recipient mailbox full");
  const seq = to.mail_seq + 1;
  const id = newId("msg");
  s.run("UPDATE agents SET mail_seq = ? WHERE id = ?", seq, to.id);
  s.run(
    `INSERT INTO mailbox (id, run_id, to_agent_id, seq, from_agent_id, kind, body, artifacts_json, idempotency_key, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    id, ctx.runId, to.id, seq, m.from, m.kind, m.body, JSON.stringify(m.artifacts), m.key, ctx.now(),
  );
  for (const a of m.artifacts) grantArtifact(s, a, to.id, m.from ?? "kernel");
  event(s, ctx.runId, to.id, "mail.delivered", { messageId: id, seq, from: m.from, kind: m.kind, artifacts: m.artifacts });
  wakeWaits(ctx, to.id);
  return { messageId: id, seq };
}

export function send(
  ctx: Ctx, from: AgentRow, args: { to: string; body: string; artifacts?: string[] }, key: string,
): { messageId: string } {
  const toId = args.to === "parent" ? from.parent_id : args.to;
  if (!toId) fail("DENIED", "root has no parent");
  const to = ctx.s.get<AgentRow>("SELECT * FROM agents WHERE id = ? AND run_id = ?", toId, ctx.runId);
  const isParent = to && to.id === from.parent_id;
  const isChild = to && to.parent_id === from.id;
  if (!to || (!isParent && !isChild)) fail("DENIED", "MVP mail is parent/child only");
  const artifacts = args.artifacts ?? [];
  for (const a of artifacts) {
    if (!hasArtifactAccess(ctx.s, a, from.id)) fail("DENIED", `no access to artifact ${a}`);
  }
  return { messageId: deliver(ctx, { to: to.id, from: from.id, kind: "mail", body: args.body, artifacts, key }).messageId };
}

export function recv(ctx: Ctx, agent: AgentRow, args: { afterSeq?: number; limit: number }) {
  const after = args.afterSeq ?? agent.mail_cursor;
  const rows = ctx.s.all<MailRow>(
    "SELECT * FROM mailbox WHERE to_agent_id = ? AND seq > ? ORDER BY seq LIMIT ?", agent.id, after, args.limit,
  );
  const last = rows.length ? rows[rows.length - 1]!.seq : after;
  if (last > agent.mail_cursor) ctx.s.run("UPDATE agents SET mail_cursor = ? WHERE id = ?", last, agent.id);
  return {
    messages: rows.map((r) => ({
      id: r.id, seq: r.seq, from: r.from_agent_id, kind: r.kind, body: r.body, artifacts: JSON.parse(r.artifacts_json) as string[],
    })),
    nextSeq: last,
  };
}

type WaitRow = { id: string; agent_id: string; syscall_id: string; condition_json: string; deadline_at: number; state: string };

function evaluate(ctx: Ctx, agentId: string, cond: WaitInput["condition"]): WaitResult | null {
  if (cond.kind === "mail") {
    const a = getAgent(ctx.s, agentId);
    return a.mail_seq > cond.afterSeq ? { kind: "mail", throughSeq: a.mail_seq } : null;
  }
  const children = cond.childIds.map((id) => {
    const c = getAgent(ctx.s, id);
    return { id: c.id, status: c.status as Status };
  });
  const done = children.filter((c) => isTerminal(c.status)).length;
  const ok = cond.mode === "all" ? done === children.length : done > 0;
  return ok ? { kind: "children", children } : null;
}

/** Validate and persist a wait. Returns the result if already satisfied, otherwise null (blocked). */
export function createWait(ctx: Ctx, agent: AgentRow, sc: SyscallRow, input: WaitInput): WaitResult | null {
  if (input.timeoutMs > ctx.policy.maxWaitMs) fail("INVALID_ARGUMENT", `timeoutMs exceeds ${ctx.policy.maxWaitMs}`);
  const cond = input.condition;
  if (cond.kind === "children") {
    if (cond.childIds.length === 0) fail("INVALID_ARGUMENT", "childIds is empty");
    for (const id of cond.childIds) {
      const c = ctx.s.get<AgentRow>("SELECT * FROM agents WHERE id = ? AND run_id = ?", id, ctx.runId);
      if (!c || c.parent_id !== agent.id) fail("DENIED", `${id} is not a direct child`);
    }
  }
  const immediate = evaluate(ctx, agent.id, cond);
  if (immediate) return immediate;
  // A wait never outlives the agent's grant or the run: it wakes at the deadline so the loop can converge.
  const grantDeadline = Date.parse((JSON.parse(ctx.s.get<{ grant_json: string }>("SELECT grant_json FROM grants WHERE id = ?", agent.grant_id)!.grant_json) as { deadlineAt: string }).deadlineAt);
  const runDeadline = ctx.s.get<{ deadline_at: number }>("SELECT deadline_at FROM runs WHERE id = ?", ctx.runId)!.deadline_at;
  const wakeBy = Math.min(ctx.now() + input.timeoutMs, grantDeadline, runDeadline);
  const id = newId("wait");
  ctx.s.run(
    `INSERT INTO waits (id, run_id, agent_id, syscall_id, condition_json, deadline_at, state, created_at)
     VALUES (?,?,?,?,?,?,'pending',?)`,
    id, ctx.runId, agent.id, sc.id, JSON.stringify(cond), wakeBy, ctx.now(),
  );
  event(ctx.s, ctx.runId, agent.id, "wait.blocked", { waitId: id, condition: cond, timeoutMs: input.timeoutMs }, sc.id);
  return null;
}

function completeWait(ctx: Ctx, w: WaitRow, result: Result<WaitResult>, state: "done" | "cancelled"): void {
  const s = ctx.s;
  const r = s.run(
    "UPDATE waits SET state = ?, result_json = ?, done_at = ? WHERE id = ? AND state = 'pending'",
    state, JSON.stringify(result), ctx.now(), w.id,
  );
  if (r.changes !== 1) return; // duplicate wake: the first result stands
  const sc = s.get<SyscallRow>("SELECT * FROM syscalls WHERE id = ?", w.syscall_id)!;
  recordResult(s, sc, result);
  const a = getAgent(s, w.agent_id);
  if (state === "done" && a.status === "waiting") {
    s.run("UPDATE agents SET status = 'runnable', state_version = state_version + 1 WHERE id = ?", a.id);
  }
  event(s, ctx.runId, a.id, state === "done" ? "wait.woken" : "wait.cancelled", { waitId: w.id, result }, w.syscall_id);
}

export function wakeWaits(ctx: Ctx, agentId: string): void {
  for (const w of ctx.s.all<WaitRow>("SELECT * FROM waits WHERE agent_id = ? AND state = 'pending'", agentId)) {
    const res = evaluate(ctx, agentId, JSON.parse(w.condition_json) as WaitInput["condition"]);
    if (res) completeWait(ctx, w, { ok: true, value: res }, "done");
  }
}

export function cancelWaits(ctx: Ctx, agentId: string, reason: string): void {
  for (const w of ctx.s.all<WaitRow>("SELECT * FROM waits WHERE agent_id = ? AND state = 'pending'", agentId)) {
    completeWait(ctx, w, { ok: false, error: { code: "CANCELLED", message: reason, retryable: false } }, "cancelled");
  }
}

/** Expire waits whose deadline passed. Returns how many were woken. */
export function sweepTimeouts(ctx: Ctx): number {
  const due = ctx.s.all<WaitRow>(
    "SELECT * FROM waits WHERE run_id = ? AND state = 'pending' AND deadline_at <= ?", ctx.runId, ctx.now(),
  );
  for (const w of due) {
    const res = evaluate(ctx, w.agent_id, JSON.parse(w.condition_json) as WaitInput["condition"]);
    completeWait(ctx, w, { ok: true, value: res ?? { kind: "timeout" } }, "done");
  }
  return due.length;
}

/** Re-evaluate every pending wait in the run (recovery: re-issue wake hints). */
export function rescanWaits(ctx: Ctx): void {
  const ids = ctx.s.all<{ agent_id: string }>(
    "SELECT DISTINCT agent_id FROM waits WHERE run_id = ? AND state = 'pending'", ctx.runId,
  );
  for (const { agent_id } of ids) wakeWaits(ctx, agent_id);
}

export function nextWaitDeadline(ctx: Ctx): number | null {
  const r = ctx.s.get<{ d: number | null }>(
    "SELECT min(deadline_at) AS d FROM waits WHERE run_id = ? AND state = 'pending'", ctx.runId,
  );
  return r?.d ?? null;
}
