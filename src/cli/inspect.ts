import type { Store } from "../store/db.ts";
import type { Kernel, RunSummary } from "../kernel/kernel.ts";
import { usd } from "../protocol/money.ts";

export type View = "tree" | "ledger" | "events" | "calls" | "metrics";

export function inspect(kernel: Kernel, runId: string, view: View): unknown {
  const s: Store = kernel.store;
  const summary = kernel.summary(runId);
  switch (view) {
    case "tree":
      return summary;
    case "ledger":
      return {
        runId,
        budget: summary.budget,
        rootAvailable: summary.rootAvailable,
        treeSpend: summary.treeSpend,
        invariantViolations: summary.invariantViolations,
        accounts: s.all("SELECT * FROM accounts WHERE run_id = ? ORDER BY rowid", runId),
        reservations: s.all("SELECT id, agent_id, amount, state, charged, price_version FROM reservations WHERE run_id = ? ORDER BY created_at", runId),
        entries: s.all("SELECT seq, account_id, kind, amount, ref, counterparty_account_id FROM ledger_entries WHERE run_id = ? ORDER BY seq", runId),
      };
    case "events":
      return s.all<{ data_json: string }>("SELECT seq, agent_id, kind, cause_id, data_json, at FROM events WHERE run_id = ? ORDER BY seq", runId)
        .map((e) => ({ ...e, data_json: undefined, data: JSON.parse(e.data_json) }));
    case "metrics":
      return kernel.metrics(runId);
    case "calls":
      return s.all<{ result_json: string | null; args_json: string }>(
        "SELECT agent_id, turn_seq, tool_index, call_id, name, state, args_json, result_json FROM syscalls WHERE run_id = ? ORDER BY agent_id, turn_seq, tool_index", runId,
      ).map((c) => ({ ...c, args_json: undefined, result_json: undefined, args: JSON.parse(c.args_json), result: c.result_json ? JSON.parse(c.result_json) : null }));
  }
}

export function renderTree(sum: RunSummary): string {
  const lines = [
    `run ${sum.runId}  status=${sum.status}  root=${sum.rootStatus}`,
    `budget ${usd(Number(sum.budget))} USD  root available ${sum.rootAvailableUsd} USD  tree spend ${usd(Number(sum.treeSpend))} USD`,
  ];
  const kids = (id: string | null) => sum.agents.filter((a) => a.parentId === id);
  const walk = (id: string | null, indent: string) => {
    for (const a of kids(id)) {
      lines.push(
        `${indent}${a.status.padEnd(10)} ${a.id}  d${a.depth}  ${a.model}  funded=${usd(Number(a.funded))} spent=${usd(Number(a.spent))}` +
        ` subtree=${usd(Number(a.subtreeSpent))}${a.accountClosed ? " [closed]" : ""}  ${JSON.stringify(a.objective.slice(0, 48))}`,
      );
      walk(a.id, indent + "  ");
    }
  };
  walk(null, "");
  if (sum.heldReservations.length) lines.push(`held reservations: ${sum.heldReservations.map((h) => `${h.id}=${h.amount}`).join(", ")}`);
  lines.push(sum.invariantViolations.length ? `INVARIANT VIOLATIONS: ${sum.invariantViolations.join("; ")}` : "ledger invariants: ok");
  return lines.join("\n");
}
