// Goal contract through the real CLI: authorise with operator keys, crash a
// goal run mid-flight (SIGKILL), pause/resume across the restart, then let an
// independent evaluator decide. No settlement may happen twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cli, tmp, writeConfig } from "../helpers/cli.ts";
import { OBJ, e2eConfig } from "../fixtures/e2e.ts";
import { readRequestLog } from "../../src/model/fixture.ts";
import { reachContract } from "../helpers/goals.ts";
import { GRANT_ROOT } from "../fixtures/e2e.ts";

const ok = (r: ReturnType<typeof cli>) => {
  assert.equal(r.code, 0, r.stderr + r.stdout);
  return r.json as any;
};

test("CLI goal: authorise, crash mid-run, pause/resume after restart, independent evaluation", () => {
  const dir = tmp("ak-goalcli-");
  const db = join(dir, "ak.db");
  const owner = ok(cli(["authority", "keygen", "--out", join(dir, "owner")]));
  const evaluator = ok(cli(["authority", "keygen", "--out", join(dir, "evaluator")]));
  ok(cli(["authority", "add", "--role", "goal", "--public-key", owner.publicKey, "--db", db]));
  ok(cli(["authority", "add", "--role", "evaluator", "--public-key", evaluator.publicKey, "--db", db]));
  // The same key cannot hold both roles.
  assert.equal(cli(["authority", "add", "--role", "evaluator", "--public-key", owner.publicKey, "--db", db]).code, 1);

  const contract = join(dir, "contract.json");
  writeFileSync(contract, JSON.stringify(reachContract("goal-cli")));
  const { contractSha256 } = ok(cli(["goal", "hash", "--contract", contract]));
  const sign = (name: string, payload: unknown, key: string) => {
    writeFileSync(join(dir, `${name}.payload.json`), JSON.stringify(payload));
    const signed = ok(cli(["authority", "sign", "--key", key, "--payload", join(dir, `${name}.payload.json`)]));
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(signed));
    return join(dir, `${name}.json`);
  };
  const auth1 = sign("auth1", {
    kind: "goal-authorization", authorizationId: "auth-cli-1", goalId: "goal-cli", revision: 1, contractSha256,
    budget: "5000000", deadlineAt: "2099-01-01T00:00:00Z", grant: GRANT_ROOT, issuedAt: "2026-12-11T00:00:00Z",
  }, join(dir, "owner/key.pem"));
  const created = ok(cli(["goal", "authorize", "--contract", contract, "--auth", auth1, "--expected-revision", "0", "--db", db]));
  assert.equal(created.status, "active");
  // An evaluator-signed "authorisation" for revision 2 is refused.
  const bogus = sign("auth2", {
    kind: "goal-authorization", authorizationId: "auth-cli-2", goalId: "goal-cli", revision: 2, contractSha256,
    budget: "500000000", deadlineAt: "2099-01-01T00:00:00Z", grant: GRANT_ROOT, issuedAt: "2026-12-11T00:00:00Z",
  }, join(dir, "evaluator/key.pem"));
  const refused = cli(["goal", "authorize", "--contract", contract, "--auth", bogus, "--expected-revision", "1", "--db", db]);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /role evaluator, not goal/);

  // Crash B right after its settlement.
  const log = join(dir, "requests.jsonl");
  const config = writeConfig(dir, e2eConfig("main", log));
  const crashed = cli(["goal", "run", "--goal", "goal-cli", "--config", config, "--budget", "4000000", "--slots", "1", "--db", db], {
    GOALKERNEL_FAULT: "after_settle@B:",
  });
  assert.equal(crashed.signal ?? (crashed.code === 137 ? "SIGKILL" : null), "SIGKILL", crashed.stderr);

  // New process: pause (nothing runs), then resume (recovers, then drives to completion).
  const paused = ok(cli(["goal", "pause", "--goal", "goal-cli", "--db", db]));
  assert.equal(paused.status, "paused");
  assert.equal(paused.runs[0].paused, true);
  const resumed = ok(cli(["goal", "resume", "--goal", "goal-cli", "--db", db]));
  assert.equal(resumed.status, "active");
  assert.equal(resumed.runs[0].status, "completed");
  assert.equal(resumed.runs[0].rootStatus, "succeeded");
  assert.equal(resumed.spent, "650000");
  assert.equal(resumed.committed, "650000");
  const bSteps = readRequestLog(log).filter((x) => x.objective === OBJ.b).map((x) => x.step);
  assert.deepEqual(bSteps, [0, 1], "B's settled turn was not re-sent");

  const h = new DatabaseSync(db, { readOnly: true });
  const dup = h.prepare("SELECT ref, count(*) AS n FROM ledger_entries WHERE kind = 'settle' GROUP BY ref HAVING n > 1").all();
  h.close();
  assert.deepEqual(dup, []);

  const evalPath = sign("eval1", {
    kind: "goal-evaluation", evaluationId: "eval-cli-1", goalId: "goal-cli", revision: 1,
    metrics: { quality: { value: 88, rubricVersion: "rubric-v1" }, cost_per_game: { value: 0.65, rubricVersion: "rubric-v1" } },
    evidence: { note: "fixture evaluator" }, evaluatedAt: "2026-12-11T00:00:00Z",
  }, join(dir, "evaluator/key.pem"));
  const done = ok(cli(["goal", "evaluate", "--goal", "goal-cli", "--evaluation", evalPath, "--db", db]));
  assert.equal(done.status, "completed");
  const stopped = ok(cli(["goal", "stop", "--goal", "goal-cli", "--db", db]));
  assert.equal(stopped.status, "completed", "stop after completion is a no-op");
  const hist = ok(cli(["goal", "history", "--goal", "goal-cli", "--db", db]));
  assert.deepEqual(hist.events.map((e: { kind: string }) => e.kind), [
    "goal.created", "goal.revision_rejected", "goal.run_started", "goal.paused", "goal.active", "goal.evaluated", "goal.completed",
  ]);
});
