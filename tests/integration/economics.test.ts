// DESIGN v1.2 §8.3 / §11.3 (M0 part): the whole tree's cost, tokens, retries
// and wall time are rebuilt from events, agree with the ledger, and duplicate
// event rows are not counted twice. Plus the offline M1 calls estimate_cost and
// query_metrics.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { cli, summary, tmp, writeConfig } from "../helpers/cli.ts";
import { calls, rootOnly, runInProcess } from "../helpers/inproc.ts";
import { e2eConfig } from "../fixtures/e2e.ts";
import { Store } from "../../src/store/db.ts";
import { computeMetrics } from "../../src/economics/metrics.ts";

test("§11.1 run: metrics from events match the ledger (0.65 USD, 6500 output tokens, 2 delegations)", () => {
  const dir = tmp();
  const db = join(dir, "ak.db");
  const cfg = e2eConfig("main");
  cfg.taskFamily = "fixture-patch";
  const s = summary(cli(["run", "--config", writeConfig(dir, cfg), "--db", db, "--slots", "1", "--json"]));
  const m = cli(["inspect", "--run", s.runId, "--db", db, "--view", "metrics", "--json"]).json as ReturnType<typeof computeMetrics>;
  assert.equal(m.confirmedCharge, "650000");
  assert.equal(m.ledgerCharge, "650000");
  assert.equal(m.unsettledReserved, "0");
  assert.equal(m.conservativeUpperBound, "650000");
  assert.equal(m.tokens.output, 6500);
  assert.equal(m.tokens.unknownAttempts, 0);
  assert.equal(m.modelCalls, 10);
  assert.equal(m.retries, 0);
  assert.equal(m.delegations, 2);
  assert.equal(m.maxDepth, 2);
  assert.ok(m.wallClockMs > 0);
  assert.equal(m.toolCalls, 11, "Root 4 + A 4 + B 3");
  assert.equal(m.failedToolCalls, 0);
  assert.deepEqual(m.discrepancies, []);

  // Each attempt carries the §8.3 fields.
  const store = new Store(db);
  const ev = store.all<{ data_json: string }>("SELECT data_json FROM events WHERE run_id = ? AND kind = 'econ.model_call'", s.runId)
    .map((e) => JSON.parse(e.data_json));
  assert.equal(ev.length, 10);
  for (const e of ev) {
    for (const k of ["attemptId", "agentId", "parentId", "taskFamily", "modelId", "effort", "priceVersion", "status", "reserved", "charge", "inputTokens", "outputTokens", "queueMs", "execMs"]) {
      assert.ok(k in e, `missing ${k}`);
    }
    assert.equal(e.taskFamily, "fixture-patch");
  }

  // Duplicate callbacks: replay every economic and tool event row. Nothing is counted twice.
  store.tx(() => {
    store.run(
      `INSERT INTO events (run_id, agent_id, kind, cause_id, data_json, at)
       SELECT run_id, agent_id, kind, cause_id, data_json, at FROM events WHERE run_id = ? AND kind IN ('econ.model_call','syscall.done')`,
      s.runId,
    );
  });
  const again = computeMetrics(store, s.runId);
  assert.equal(again.confirmedCharge, "650000");
  assert.equal(again.modelCalls, 10);
  assert.equal(again.toolCalls, 11);
  assert.equal(again.duplicateEventsIgnored, 21);
  assert.deepEqual(again.discrepancies, []);

  // Subtree scope: A's subtree is A + B; self is A alone.
  const a = s.agents[1]!;
  assert.equal(computeMetrics(store, s.runId, { scope: "subtree", agentId: a.id }).confirmedCharge, "650000");
  assert.equal(computeMetrics(store, s.runId, { scope: "self", agentId: a.id }).confirmedCharge, "400000");
  store.close();
});

test("estimate_cost and query_metrics are offered, read-only and grant-scoped", async () => {
  const { store, runId, summary: s } = await runInProcess(rootOnly([
    { calls: [
      { name: "estimate_cost", args: { modelId: "fixture:standard", effort: "low", inputTokens: 1000, outputTokens: 2000, reasoningTokens: 500, attempts: 3 } },
      { name: "estimate_cost", args: { modelId: "fixture:premium", effort: "high", inputTokens: 0, outputTokens: 1 } },
    ], usage: { outputTokens: 100 } },
    { calls: [{ name: "query_metrics", args: { scope: "self" } }] },
    { calls: [{ name: "exit", args: { summary: "done" } }] },
  ], (c) => { c.run.requestedGrant = { ...c.run.requestedGrant, modelIds: ["fixture:small", "fixture:standard"] }; }));
  const cs = calls(store, runId);
  const est = cs[0]!.result.value;
  // (2000 + 500) output tokens × 100 µUSD × 3 attempts; input is free in the fixture price list.
  assert.equal(est.estimatedCharge, "750000");
  assert.equal(est.priceVersion, "fx-2026-12");
  assert.ok(est.unknownComponents.length > 0);
  assert.equal(cs[1]!.result.error?.code, "DENIED", "ungranted model cannot even be priced");
  const qm = cs[2]!.result.value;
  assert.equal(qm.confirmedCharge, "10000", "the first turn (100 output tokens) is already booked");
  assert.deepEqual(qm.discrepancies, []);
  assert.equal(s.rootAvailable, "19990000", "estimates never move money");
});
