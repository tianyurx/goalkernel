// Scheduler (§4 step 4–5). Turn-granular, fair (least recently scheduled first),
// at most `slots` concurrent slices per run. Blocking waits release their slot,
// so a single slot is enough to run children and grandchildren.
import { event } from "../store/db.ts";
import { nextWaitDeadline, sweepTimeouts } from "../mailbox/mailbox.ts";
import { converge, requestTerminal } from "./lifecycle.ts";
import { runSlice } from "./agent-loop.ts";
import type { Ctx } from "./ctx.ts";
import { isTerminal } from "../protocol/types.ts";

export type DriveOutcome = "completed" | "settling" | "stalled" | "paused";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function drive(ctx: Ctx, slots: number): Promise<DriveOutcome> {
  const active = new Map<string, Promise<void>>();
  for (;;) {
    converge(ctx);
    ctx.s.tx(() => {
      sweepTimeouts(ctx);
      const run = ctx.s.get<{ deadline_at: number; root_agent_id: string }>("SELECT deadline_at, root_agent_id FROM runs WHERE id = ?", ctx.runId)!;
      const root = ctx.s.get<{ status: string }>("SELECT status FROM agents WHERE id = ?", run.root_agent_id)!;
      if (ctx.now() > run.deadline_at && !isTerminal(root.status) && root.status !== "cancelling") {
        requestTerminal(ctx, run.root_agent_id, "failed", "run deadline passed");
      }
    });
    converge(ctx);
    const { status, paused } = ctx.s.get<{ status: string; paused: number }>("SELECT status, paused FROM runs WHERE id = ?", ctx.runId)!;
    if (status !== "active" && active.size === 0) return status as DriveOutcome;
    // Paused (goal-level control, §25.2): start nothing new; let in-flight slices finish and settle.
    if (paused && status === "active") {
      if (active.size === 0) {
        ctx.s.tx(() => event(ctx.s, ctx.runId, null, "run.paused", {}));
        return "paused";
      }
      await Promise.race(active.values());
      continue;
    }

    const free = slots - active.size;
    if (free > 0) {
      const ready = ctx.s.all<{ id: string }>(
        `SELECT id FROM agents WHERE run_id = ? AND status = 'runnable' AND lease_fence IS NULL
         ORDER BY last_scheduled_at, created_seq`,
        ctx.runId,
      ).filter((r) => !active.has(r.id)).slice(0, free);
      for (const { id } of ready) {
        active.set(id, runSlice(ctx, id).finally(() => active.delete(id)));
      }
    }
    if (active.size > 0) {
      await Promise.race(active.values());
      continue;
    }
    const next = nextWaitDeadline(ctx);
    if (next === null) {
      ctx.s.tx(() => event(ctx.s, ctx.runId, null, "run.stalled", { reason: "nothing runnable and no pending timers" }));
      return "stalled";
    }
    await sleep(Math.min(Math.max(next - ctx.now(), 1), 250));
  }
}
