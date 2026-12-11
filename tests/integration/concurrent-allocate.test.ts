// "并发拨款只按余额成功": separate OS processes race for one parent's balance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { available, checkInvariants, getAccount } from "../../src/ledger/ledger.ts";
import { Store } from "../../src/store/db.ts";
import { ledgerWorld } from "../helpers/ledger-world.ts";
import { ROOT } from "../helpers/cli.ts";

const run = promisify(execFile);

test("12 processes each request 0.30 of a 1.00 USD balance: exactly 3 succeed", async () => {
  const w = ledgerWorld(1_000_000);
  const kids = Array.from({ length: 12 }, () => w.child(w.root));
  w.s.close();
  const start = String(Date.now() + 600);
  const worker = join(ROOT, "tests/helpers/alloc-worker.ts");
  const outs = await Promise.all(kids.map((k) =>
    run(process.execPath, ["--disable-warning=ExperimentalWarning", worker, w.path, w.root, k, "300000", start]).then((r) => r.stdout)));
  assert.equal(outs.filter((o) => o === "ok").length, 3, outs.join(","));
  assert.ok(outs.every((o) => o === "ok" || o === "BUDGET_EXHAUSTED"), outs.join(","));
  const s = new Store(w.path);
  assert.equal(available(getAccount(s, w.root)), 100_000);
  assert.deepEqual(checkInvariants(s, w.runId), []);
  s.close();
});
