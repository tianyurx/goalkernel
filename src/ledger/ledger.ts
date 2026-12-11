// Hierarchical atomic budget, DESIGN.md §6.
//
//   available = funded - spent - reserved - openChildFunding - closedChildSpend  >= 0
//
// Every function here must run inside Store.tx. Each movement is written as an
// append-only ledger entry keyed by (account, kind, ref), so replaying the same
// logical operation is rejected by the database rather than double-counted.
import { fail } from "../protocol/errors.ts";
import { add, assertMicro, sub } from "../protocol/money.ts";
import { type Store, newId } from "../store/db.ts";

export type Account = {
  id: string;
  run_id: string;
  agent_id: string;
  parent_account_id: string | null;
  funded: number;
  spent: number;
  reserved: number;
  open_child_funding: number;
  closed_child_spend: number;
  closed: number;
};

export function available(a: Account): number {
  return a.funded - a.spent - a.reserved - a.open_child_funding - a.closed_child_spend;
}

/** Spend of this account plus everything already closed into it. */
export function closedSubtreeSpend(a: Account): number {
  return add(a.spent, a.closed_child_spend);
}

function need(s: Store): void {
  if (!s.inTx) throw new Error("ledger operations require a transaction");
}

export function getAccount(s: Store, id: string): Account {
  const a = s.get<Account>("SELECT * FROM accounts WHERE id = ?", id);
  if (!a) fail("INVALID_ARGUMENT", "unknown account");
  return a;
}

function entry(
  s: Store, runId: string, accountId: string, kind: string, amount: number, ref: string,
  counterparty: string | null = null, detail: Record<string, unknown> | null = null, at = Date.now(),
): void {
  s.run(
    `INSERT INTO ledger_entries (run_id, account_id, kind, amount, ref, counterparty_account_id, detail_json, at)
     VALUES (?,?,?,?,?,?,?,?)`,
    runId, accountId, kind, assertMicro(amount), ref, counterparty, detail ? JSON.stringify(detail) : null, at,
  );
}

export function openAccount(s: Store, runId: string, agentId: string, parentAccountId: string | null): string {
  need(s);
  const id = newId("acct");
  s.run("INSERT INTO accounts (id, run_id, agent_id, parent_account_id) VALUES (?,?,?,?)", id, runId, agentId, parentAccountId);
  return id;
}

/** Root funding = the run's hard cap. Only the trusted entry calls this. */
export function fundRoot(s: Store, accountId: string, amount: number, ref: string): void {
  need(s);
  const a = getAccount(s, accountId);
  if (a.parent_account_id !== null) fail("DENIED", "only a root account can be funded externally");
  s.run("UPDATE accounts SET funded = ? WHERE id = ?", add(a.funded, assertMicro(amount)), accountId);
  entry(s, a.run_id, accountId, "fund", amount, ref);
}

/** Move `amount` from a parent's available balance into a direct child's funding. */
export function allocate(s: Store, parentId: string, childId: string, amount: number, ref: string): { remaining: number } {
  need(s);
  assertMicro(amount);
  const p = getAccount(s, parentId);
  const c = getAccount(s, childId);
  if (c.parent_account_id !== parentId) fail("DENIED", "not a direct child account");
  if (p.closed || c.closed) fail("DENIED", "account closed");
  if (available(p) < amount) fail("BUDGET_EXHAUSTED", `available ${available(p)} < requested ${amount}`);
  s.run("UPDATE accounts SET open_child_funding = ? WHERE id = ?", add(p.open_child_funding, amount), parentId);
  s.run("UPDATE accounts SET funded = ? WHERE id = ?", add(c.funded, amount), childId);
  entry(s, p.run_id, parentId, "allocate_out", amount, ref, childId);
  entry(s, c.run_id, childId, "allocate_in", amount, ref, parentId);
  return { remaining: available(getAccount(s, parentId)) };
}

export function reserve(
  s: Store, accountId: string, amount: number, reservationId: string, agentId: string, priceVersion: string,
): void {
  need(s);
  assertMicro(amount);
  const a = getAccount(s, accountId);
  if (a.closed) fail("DENIED", "account closed");
  if (available(a) < amount) fail("BUDGET_EXHAUSTED", `available ${available(a)} < quote ${amount}`);
  s.run("UPDATE accounts SET reserved = ? WHERE id = ?", add(a.reserved, amount), accountId);
  s.run(
    `INSERT INTO reservations (id, run_id, account_id, agent_id, amount, state, price_version, created_at)
     VALUES (?,?,?,?,?,'held',?,?)`,
    reservationId, a.run_id, accountId, agentId, amount, priceVersion, Date.now(),
  );
  entry(s, a.run_id, accountId, "reserve", amount, reservationId);
}

type Reservation = { id: string; run_id: string; account_id: string; amount: number; state: string; charged: number | null };

export type SettleOutcome = { charged: number; overrun: number };

/**
 * Settle a held reservation with the actual charge. Settlement uses the
 * original reservation key, so a second settle of the same reservation is a
 * CONFLICT. If the provider charged more than reserved, the reserved part is
 * spent, the excess is written as an explicit `overrun` entry, and the run's
 * new spending is halted (§6.2) — never silently truncated.
 */
export function settle(s: Store, reservationId: string, charge: number): SettleOutcome {
  need(s);
  assertMicro(charge);
  const r = s.get<Reservation>("SELECT * FROM reservations WHERE id = ?", reservationId);
  if (!r) fail("INVALID_ARGUMENT", "unknown reservation");
  if (r.state !== "held") fail("CONFLICT", `reservation already ${r.state}`);
  const a = getAccount(s, r.account_id);
  const booked = Math.min(charge, r.amount);
  const overrun = charge - booked;
  s.run(
    "UPDATE accounts SET reserved = ?, spent = ? WHERE id = ?",
    sub(a.reserved, r.amount), add(a.spent, booked), a.id,
  );
  s.run("UPDATE reservations SET state = 'settled', charged = ?, settled_at = ? WHERE id = ?", charge, Date.now(), r.id);
  entry(s, r.run_id, a.id, "settle", booked, r.id, null, { reserved: r.amount, charged: charge });
  if (overrun > 0) {
    entry(s, r.run_id, a.id, "overrun", overrun, r.id, null, { reserved: r.amount, charged: charge });
    s.run("UPDATE runs SET spend_halted = 1 WHERE id = ?", r.run_id);
  }
  return { charged: charge, overrun };
}

/** Release a reservation whose request is confirmed not sent (or provider-confirmed zero). */
export function release(s: Store, reservationId: string): void {
  need(s);
  const r = s.get<Reservation>("SELECT * FROM reservations WHERE id = ?", reservationId);
  if (!r) fail("INVALID_ARGUMENT", "unknown reservation");
  if (r.state !== "held") fail("CONFLICT", `reservation already ${r.state}`);
  const a = getAccount(s, r.account_id);
  s.run("UPDATE accounts SET reserved = ? WHERE id = ?", sub(a.reserved, r.amount), a.id);
  s.run("UPDATE reservations SET state = 'released', charged = 0, settled_at = ? WHERE id = ?", Date.now(), r.id);
  entry(s, r.run_id, a.id, "release", r.amount, r.id);
}

export function canClose(s: Store, childId: string): boolean {
  const c = getAccount(s, childId);
  if (c.closed || c.parent_account_id === null) return false;
  if (c.reserved !== 0 || c.open_child_funding !== 0) return false;
  const held = s.get<{ n: number }>("SELECT count(*) AS n FROM reservations WHERE account_id = ? AND state = 'held'", childId);
  return (held?.n ?? 0) === 0;
}

/**
 * Close a settled child (leaf-up, exactly once). The parent's lock on the whole
 * allocation is removed, the child's subtree spend moves to closedChildSpend,
 * and the difference returns to the parent's available balance.
 */
export function closeChild(s: Store, childId: string): { returned: number; subtreeSpend: number } {
  need(s);
  const c = getAccount(s, childId);
  if (c.parent_account_id === null) fail("INVALID_ARGUMENT", "root account is not closed into a parent");
  if (c.closed) fail("CONFLICT", "account already closed");
  if (!canClose(s, childId)) fail("CONFLICT", "child has open reservations or open children");
  const p = getAccount(s, c.parent_account_id);
  const subtreeSpend = closedSubtreeSpend(c);
  s.run(
    "UPDATE accounts SET open_child_funding = ?, closed_child_spend = ? WHERE id = ?",
    sub(p.open_child_funding, c.funded), add(p.closed_child_spend, subtreeSpend), p.id,
  );
  s.run("UPDATE accounts SET closed = 1, closed_at = ? WHERE id = ?", Date.now(), c.id);
  entry(s, c.run_id, p.id, "close_child", subtreeSpend, c.id, c.id, { funded: c.funded, returned: c.funded - subtreeSpend });
  entry(s, c.run_id, c.id, "closed_into_parent", c.funded, c.id, p.id);
  return { returned: c.funded - subtreeSpend, subtreeSpend };
}

/** Recursive spend (settled) of an account's whole subtree, closed or open. */
export function subtreeSpend(s: Store, accountId: string): number {
  const a = getAccount(s, accountId);
  if (a.closed) return closedSubtreeSpend(a);
  let total = closedSubtreeSpend(a);
  for (const ch of s.all<{ id: string }>("SELECT id FROM accounts WHERE parent_account_id = ? AND closed = 0", accountId)) {
    total = add(total, subtreeSpend(s, ch.id));
  }
  return total;
}

/**
 * Full audit of a run's accounts. Returns human-readable violations; empty
 * means every §6.1 invariant holds and total funds are conserved.
 */
export function checkInvariants(s: Store, runId: string): string[] {
  const v: string[] = [];
  const accts = s.all<Account>("SELECT * FROM accounts WHERE run_id = ?", runId);
  const byParent = new Map<string, Account[]>();
  for (const a of accts) {
    if (a.parent_account_id) {
      const list = byParent.get(a.parent_account_id) ?? [];
      list.push(a);
      byParent.set(a.parent_account_id, list);
    }
  }
  for (const a of accts) {
    if (available(a) < 0) v.push(`${a.id}: negative available`);
    const kids = byParent.get(a.id) ?? [];
    const openFunding = kids.filter((k) => !k.closed).reduce((t, k) => t + k.funded, 0);
    const closedSpend = kids.filter((k) => k.closed).reduce((t, k) => t + closedSubtreeSpend(k), 0);
    if (openFunding !== a.open_child_funding) v.push(`${a.id}: openChildFunding ${a.open_child_funding} != ${openFunding}`);
    if (closedSpend !== a.closed_child_spend) v.push(`${a.id}: closedChildSpend ${a.closed_child_spend} != ${closedSpend}`);
    const held = s.get<{ t: number | null }>(
      "SELECT sum(amount) AS t FROM reservations WHERE account_id = ? AND state = 'held'", a.id,
    );
    if ((held?.t ?? 0) !== a.reserved) v.push(`${a.id}: reserved ${a.reserved} != held ${held?.t ?? 0}`);
    if (a.closed && (a.reserved !== 0 || a.open_child_funding !== 0)) v.push(`${a.id}: closed with open amounts`);
  }
  // Conservation: the root hard cap equals everything still free or held in open
  // accounts plus every microUSD ever spent, counted once.
  const root = accts.find((a) => a.parent_account_id === null);
  if (root) {
    const open = accts.filter((a) => !a.closed);
    const free = open.reduce((t, a) => t + available(a) + a.reserved, 0);
    const spent = accts.reduce((t, a) => t + a.spent, 0);
    if (free + spent !== root.funded) v.push(`conservation: free ${free} + spent ${spent} != cap ${root.funded}`);
    const run = s.get<{ budget: number }>("SELECT budget FROM runs WHERE id = ?", runId);
    if (run && run.budget !== root.funded) v.push(`root funded ${root.funded} != run budget ${run.budget}`);
  }
  return v;
}
