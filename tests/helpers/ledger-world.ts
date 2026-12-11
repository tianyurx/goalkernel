import { join } from "node:path";
import { Store } from "../../src/store/db.ts";
import { fundRoot, openAccount } from "../../src/ledger/ledger.ts";
import { tmp } from "./cli.ts";

/** A bare run row plus a funded root account — enough to exercise the ledger alone. */
export function ledgerWorld(cap: number, path = join(tmp(), "ledger.db")) {
  const s = new Store(path);
  const runId = "run_ledger";
  const root = s.tx(() => {
    s.run(
      `INSERT INTO runs (id, project_id, objective, status, config_json, policy_version, budget, deadline_at, created_at)
       VALUES (?, 'p', 'ledger test', 'active', '{}', 'v', ?, 0, 0)`, runId, cap,
    );
    const id = openAccount(s, runId, "agent_root", null);
    fundRoot(s, id, cap, runId);
    return id;
  });
  let n = 0;
  const child = (parent: string) => s.tx(() => openAccount(s, runId, `agent_${++n}`, parent));
  return { s, runId, root, child, path };
}
