import { join } from "node:path";
import { Store } from "../../src/store/db.ts";
import { Kernel, type FixtureRunConfig as RunConfig } from "../../src/kernel/kernel.ts";
import type { FixtureStep } from "../../src/model/fixture.ts";
import { tmp } from "./cli.ts";
import { e2eConfig, OBJ } from "../fixtures/e2e.ts";

export async function runInProcess(cfg: RunConfig, slots = 1) {
  const dir = tmp();
  const store = new Store(join(dir, "ak.db"));
  const kernel = new Kernel(store);
  const runId = kernel.createRun(cfg);
  const summary = await kernel.drive(runId, { slots });
  return { dir, store, kernel, runId, summary };
}

/** A single-root config whose root follows `steps`. */
export function rootOnly(steps: FixtureStep[], mutate: (c: RunConfig) => void = () => {}): RunConfig {
  const cfg = e2eConfig("solo");
  cfg.gateway.scripts = { [OBJ.root]: steps };
  mutate(cfg);
  return cfg;
}

export type CallRow = { agent_id: string; name: string; state: string; result_json: string | null; turn_seq: number; tool_index: number };

export function calls(store: Store, runId: string): (CallRow & { result: { ok: boolean; value?: any; error?: { code: string; message: string } } })[] {
  return store.all<CallRow>("SELECT * FROM syscalls WHERE run_id = ? ORDER BY agent_id, turn_seq, tool_index", runId)
    .map((c) => ({ ...c, result: JSON.parse(c.result_json ?? "null") }));
}
