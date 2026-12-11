// Random delegation trees driven through the real kernel loop (§11 测试清单:
// 随机树). Random fan-out, budgets (some too small), kills and slot counts.
// Whatever happens, the run must converge with every invariant intact.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { Store } from "../../src/store/db.ts";
import { Kernel } from "../../src/kernel/kernel.ts";
import type { FixtureStep } from "../../src/model/fixture.ts";
import { computeMetrics } from "../../src/economics/metrics.ts";
import { e2eConfig, GRANT_ROOT, OBJ } from "../fixtures/e2e.ts";
import { tmp } from "../helpers/cli.ts";

function prng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
}

const M = { modelId: "fixture:standard", effort: "low", maxOutputTokens: 1000 } as const;

for (const seed of [3, 11, 29, 101, 777, 4242, 9001, 31337]) {
  test(`random tree seed ${seed}`, async () => {
    const rnd = prng(seed);
    const int = (n: number) => Math.floor(rnd() * n);
    const scripts: Record<string, FixtureStep[]> = {};
    let n = 0;
    const node = (depth: number): string => {
      const obj = `N${n++}@${depth}: random node`;
      const usage = { outputTokens: int(800) };
      if (depth === 2 || rnd() < 0.25) {
        scripts[obj] = [
          { calls: [{ name: "execute", args: { toolId: "artifact.put", input: { name: `${obj}.txt`, content: obj } } }], usage },
          rnd() < 0.15
            ? { text: "stuck" }
            : { calls: [{ name: "exit", args: { summary: obj, artifacts: ["$last:execute.artifacts.0"] } }] },
          { text: "still stuck" },
        ];
        return obj;
      }
      const kids = Array.from({ length: 1 + int(3) }, () => node(depth + 1));
      const leaf = depth + 1 === 2;
      const grant = { ...GRANT_ROOT, maySpawn: !leaf, maxDepthRemaining: leaf ? 0 : 1, maxDirectChildren: leaf ? 0 : 4 };
      const spawns = kids.map((k) => ({ name: "spawn", args: { objective: k, grant, budget: String(int(700_000)), model: M } }));
      const killFirst = rnd() < 0.3;
      scripts[obj] = [
        { calls: spawns, usage },
        { calls: [
          ...(killFirst ? [{ name: "kill", args: { childId: "$last:spawn.agentId", reason: "random kill" } }] : []),
          { name: "wait", args: { condition: { kind: "children", childIds: "$all:spawn.agentId", mode: rnd() < 0.5 ? "all" : "any" }, timeoutMs: 20000 } },
        ] },
        { calls: [{ name: "recv", args: { limit: 20 } }] },
        { calls: [{ name: "exit", args: { summary: obj } }] },
      ];
      return obj;
    };
    const rootObj = node(0);
    const cfg = e2eConfig("solo");
    cfg.run.objective = rootObj;
    cfg.gateway.scripts = scripts;
    cfg.run.budget = String(500_000 + int(3_000_000));
    cfg.policy = { slots: 1 + int(4) };
    void OBJ;

    const store = new Store(join(tmp(), "ak.db"));
    const kernel = new Kernel(store);
    const runId = kernel.createRun(cfg);
    const s = await kernel.drive(runId);

    assert.equal(s.status, "completed", `seed ${seed}: ${s.outcome}`);
    assert.deepEqual(s.invariantViolations, []);
    assert.ok(s.agents.every((a) => ["succeeded", "failed", "cancelled"].includes(a.status)));
    assert.ok(s.agents.slice(1).every((a) => a.accountClosed), "all child accounts closed leaf-up");
    assert.equal(Number(s.rootAvailable) + Number(s.treeSpend), Number(cfg.run.budget), "cap = free + spent");
    const pending = store.get<{ n: number }>("SELECT count(*) AS n FROM syscalls WHERE run_id = ? AND state != 'done'", runId)!.n;
    assert.equal(pending, 0, "every proposed call has a result");
    const m = computeMetrics(store, runId);
    assert.deepEqual(m.discrepancies, []);
    assert.equal(m.confirmedCharge, s.treeSpend);
    assert.equal(m.delegations, s.agents.length - 1);
    store.close();
  });
}
