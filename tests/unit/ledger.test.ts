import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocate, available, checkInvariants, closeChild, getAccount, release, reserve, settle,
} from "../../src/ledger/ledger.ts";
import { KernelError } from "../../src/protocol/errors.ts";
import { ledgerWorld } from "../helpers/ledger-world.ts";

const USD = 1_000_000;

test("§6.1 worked example: 20 → A 3 → B 0.8; A spends 0.40, B 0.25 → Root 19.35", () => {
  const w = ledgerWorld(20 * USD);
  const { s } = w;
  const a = w.child(w.root);
  const b = w.child(a);
  s.tx(() => allocate(s, w.root, a, 3 * USD, "spawnA"));
  assert.equal(available(getAccount(s, w.root)), 17 * USD);
  s.tx(() => allocate(s, a, b, 800_000, "spawnB"));
  s.tx(() => { reserve(s, a, 500_000, "rA", "A", "v"); settle(s, "rA", 400_000); });
  s.tx(() => { reserve(s, b, 500_000, "rB", "B", "v"); settle(s, "rB", 250_000); });
  s.tx(() => closeChild(s, b));
  assert.equal(available(getAccount(s, a)), 2_350_000);
  s.tx(() => closeChild(s, a));
  assert.equal(available(getAccount(s, w.root)), 19_350_000);
  assert.equal(getAccount(s, w.root).closed_child_spend, 650_000);
  assert.deepEqual(checkInvariants(s, w.runId), []);
});

test("double settle, double close, closing out of order and overdraw are all refused", () => {
  const w = ledgerWorld(USD);
  const { s } = w;
  const a = w.child(w.root);
  const b = w.child(a);
  s.tx(() => allocate(s, w.root, a, 600_000, "x"));
  s.tx(() => allocate(s, a, b, 100_000, "y"));
  assert.throws(() => s.tx(() => allocate(s, w.root, a, 500_000, "z")), (e: KernelError) => e.code === "BUDGET_EXHAUSTED");
  assert.throws(() => s.tx(() => allocate(s, w.root, a, 100, "x")), /UNIQUE/, "same allocation ref twice");
  s.tx(() => reserve(s, b, 50_000, "r1", "B", "v"));
  assert.throws(() => s.tx(() => closeChild(s, b)), (e: KernelError) => e.code === "CONFLICT", "open reservation");
  assert.throws(() => s.tx(() => closeChild(s, a)), (e: KernelError) => e.code === "CONFLICT", "parent before child");
  s.tx(() => settle(s, "r1", 10_000));
  assert.throws(() => s.tx(() => settle(s, "r1", 10_000)), (e: KernelError) => e.code === "CONFLICT");
  assert.throws(() => s.tx(() => release(s, "r1")), (e: KernelError) => e.code === "CONFLICT");
  s.tx(() => closeChild(s, b));
  assert.throws(() => s.tx(() => closeChild(s, b)), (e: KernelError) => e.code === "CONFLICT");
  assert.deepEqual(checkInvariants(s, w.runId), []);
});

test("the database itself rejects a negative balance and ledger rewrites", () => {
  const w = ledgerWorld(USD);
  const { s } = w;
  assert.throws(() => s.run("UPDATE accounts SET spent = ? WHERE id = ?", 2 * USD, w.root), /CHECK constraint/);
  assert.throws(() => s.run("UPDATE ledger_entries SET amount = 0"), /append-only/);
  assert.throws(() => s.run("DELETE FROM ledger_entries"), /append-only/);
  s.run("INSERT INTO events (run_id, kind, data_json, at) VALUES (?, 'x', '{}', 0)", w.runId);
  assert.throws(() => s.run("DELETE FROM events"), /append-only/);
  assert.throws(() => s.run("UPDATE events SET kind = 'y'"), /append-only/);
});

test("provider overrun: excess is recorded explicitly and spending halts", () => {
  const w = ledgerWorld(USD);
  const { s } = w;
  s.tx(() => reserve(s, w.root, 100_000, "r", "root", "v"));
  const out = s.tx(() => settle(s, "r", 130_000));
  assert.equal(out.overrun, 30_000);
  const e = s.get<{ amount: number }>("SELECT amount FROM ledger_entries WHERE kind = 'overrun'");
  assert.equal(e?.amount, 30_000);
  assert.equal(s.get<{ spend_halted: number }>("SELECT spend_halted FROM runs")?.spend_halted, 1);
  assert.deepEqual(checkInvariants(s, w.runId), []);
});
