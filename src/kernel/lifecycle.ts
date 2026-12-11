// State machine and convergence (§10).
//   runnable → running → runnable | waiting | cancelling | failed
//   waiting  → runnable | cancelling
//   runnable → cancelling
//   cancelling → succeeded | failed | cancelled
// Normal exit also goes through `cancelling` so that a subtree converges before
// the terminal state is published. Operation-terminal (status) and money-
// terminal (account closed) are separate: a terminal agent with an unresolved
// charge keeps its account open until reconciliation.
import type { Status, TerminalStatus } from "../protocol/types.ts";
import { isTerminal } from "../protocol/types.ts";
import { fail } from "../protocol/errors.ts";
import { event } from "../store/db.ts";
import { canClose, closeChild } from "../ledger/ledger.ts";
import { appendContext } from "../context/context.ts";
import { cancelWaits, deliver, recordResult, wakeWaits } from "../mailbox/mailbox.ts";
import { type AgentRow, type Ctx, type SyscallRow, getAgent, childrenOf } from "./ctx.ts";

export const TRANSITIONS: Record<Status, readonly Status[]> = {
  runnable: ["running", "cancelling"],
  running: ["runnable", "waiting", "cancelling", "failed"],
  waiting: ["runnable", "cancelling"],
  cancelling: ["succeeded", "failed", "cancelled"],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export function canTransition(from: Status, to: Status): boolean {
  return TRANSITIONS[from].includes(to);
}

export function setStatus(ctx: Ctx, agent: AgentRow, to: Status, why: string): void {
  if (!canTransition(agent.status, to)) fail("CONFLICT", `illegal transition ${agent.status} → ${to}`);
  const r = ctx.s.run(
    "UPDATE agents SET status = ?, state_version = state_version + 1, terminal_at = ? WHERE id = ? AND state_version = ?",
    to, isTerminal(to) ? ctx.now() : null, agent.id, agent.state_version,
  );
  if (r.changes !== 1) fail("CONFLICT", "agent state changed concurrently");
  event(ctx.s, ctx.runId, agent.id, "agent.status", { from: agent.status, to, why });
}

/**
 * Begin moving an agent (and its live subtree) toward a terminal state.
 * Idempotent: an agent already cancelling or terminal keeps its first intent.
 */
export function requestTerminal(
  ctx: Ctx, agentId: string, desired: TerminalStatus, reason: string,
  result?: { summary: string; artifacts: string[] },
): "cancelling" | "terminal" {
  const a = getAgent(ctx.s, agentId);
  if (isTerminal(a.status)) return "terminal";
  if (a.status !== "cancelling") {
    ctx.s.run(
      "UPDATE agents SET desired_terminal = ?, terminal_reason = ?, exit_summary = ?, exit_artifacts = ? WHERE id = ?",
      desired, reason, result?.summary ?? null, result ? JSON.stringify(result.artifacts) : null, a.id,
    );
    setStatus(ctx, getAgent(ctx.s, a.id), "cancelling", reason);
    cancelWaits(ctx, a.id, reason);
    ctx.aborts.get(a.id)?.abort(new Error(reason));
  }
  for (const c of childrenOf(ctx.s, a.id)) {
    if (!isTerminal(c.status)) requestTerminal(ctx, c.id, "cancelled", `ancestor ${a.id}: ${reason}`);
  }
  return "cancelling";
}

function hasInFlightAttempt(ctx: Ctx, agentId: string): boolean {
  return !!ctx.s.get(
    "SELECT 1 AS x FROM operation_intents WHERE agent_id = ? AND state IN ('reserved','may_have_started')", agentId,
  );
}

function finalize(ctx: Ctx, a: AgentRow): void {
  // Every tool call proposed in a committed turn gets exactly one logical result.
  for (const sc of ctx.s.all<SyscallRow>("SELECT * FROM syscalls WHERE agent_id = ? AND state != 'done' ORDER BY turn_seq, tool_index", a.id)) {
    recordResult(ctx.s, sc, { ok: false, error: { code: "CANCELLED", message: "agent terminated before this call ran", retryable: false } });
  }
  const to: TerminalStatus = a.desired_terminal ?? "cancelled";
  setStatus(ctx, a, to, a.terminal_reason ?? "converged");
  if (a.parent_id) {
    const parent = getAgent(ctx.s, a.parent_id);
    if (!isTerminal(parent.status)) {
      const artifacts = to === "succeeded" && a.exit_artifacts ? (JSON.parse(a.exit_artifacts) as string[]) : [];
      deliver(ctx, {
        to: parent.id,
        from: a.id,
        kind: "exit",
        body: JSON.stringify({ childId: a.id, status: to, summary: a.exit_summary, reason: a.terminal_reason }),
        artifacts,
        key: `exit:${a.id}`,
      });
    }
    wakeWaits(ctx, a.parent_id);
  }
  appendContext(ctx.s, a.id, "system", { role: "system", content: `kernel: agent finished as ${to}` }, "lifecycle");
}

/**
 * Drive every cancelling agent whose subtree has settled into its terminal
 * state, then close accounts leaf-up. Runs to a fixed point. One transaction.
 */
export function converge(ctx: Ctx): void {
  ctx.s.tx(() => {
    for (let changed = true; changed;) {
      changed = false;
      const cancelling = ctx.s.all<AgentRow>(
        "SELECT * FROM agents WHERE run_id = ? AND status = 'cancelling' AND lease_fence IS NULL ORDER BY depth DESC, created_seq",
        ctx.runId,
      );
      for (const a of cancelling) {
        if (childrenOf(ctx.s, a.id).some((c) => !isTerminal(c.status))) continue;
        if (hasInFlightAttempt(ctx, a.id)) continue;
        finalize(ctx, getAgent(ctx.s, a.id));
        changed = true;
      }
      const closable = ctx.s.all<AgentRow & { closed: number }>(
        `SELECT ag.* FROM agents ag JOIN accounts ac ON ac.id = ag.account_id
         WHERE ag.run_id = ? AND ag.status IN ('succeeded','failed','cancelled') AND ac.closed = 0 AND ag.parent_id IS NOT NULL
         ORDER BY ag.depth DESC, ag.created_seq`,
        ctx.runId,
      );
      for (const a of closable) {
        if (!canClose(ctx.s, a.account_id)) continue;
        const r = closeChild(ctx.s, a.account_id);
        event(ctx.s, ctx.runId, a.id, "account.closed", { accountId: a.account_id, returned: r.returned, subtreeSpend: r.subtreeSpend });
        changed = true;
      }
    }
    updateRunStatus(ctx);
  });
}

export function updateRunStatus(ctx: Ctx): void {
  const run = ctx.s.get<{ status: string; root_agent_id: string }>("SELECT status, root_agent_id FROM runs WHERE id = ?", ctx.runId)!;
  const root = getAgent(ctx.s, run.root_agent_id);
  if (!isTerminal(root.status)) return;
  const open = ctx.s.get<{ n: number }>(
    "SELECT count(*) AS n FROM accounts WHERE run_id = ? AND closed = 0 AND parent_account_id IS NOT NULL", ctx.runId,
  )?.n ?? 0;
  const held = ctx.s.get<{ n: number }>(
    "SELECT count(*) AS n FROM reservations WHERE run_id = ? AND state = 'held'", ctx.runId,
  )?.n ?? 0;
  const next = open === 0 && held === 0 ? "completed" : "settling";
  if (next !== run.status) {
    ctx.s.run("UPDATE runs SET status = ?, finished_at = ? WHERE id = ?", next, ctx.now(), ctx.runId);
    event(ctx.s, ctx.runId, null, "run.status", { to: next, root: root.status, openAccounts: open, heldReservations: held });
  }
}
