// goalkernel CLI (§9): run, resume, inspect, cancel, reconcile.
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Store } from "../store/db.ts";
import { Kernel, type RunConfig, type RunSummary } from "../kernel/kernel.ts";
import { KernelError } from "../protocol/errors.ts";
import { inspect, renderTree, type View } from "./inspect.ts";
import { GOAL_USAGE, goalCommand } from "./goal-cli.ts";

const USAGE = `usage:
  goalkernel run --config FILE [--slots N] [--run-id ID] [--db PATH] [--json]
  goalkernel resume --run ID [--slots N] [--db PATH] [--json]
  goalkernel inspect --run ID [--view tree|ledger|events|calls|metrics] [--db PATH] [--json]
  goalkernel cancel --run ID [--db PATH] [--json]
  goalkernel reconcile --run ID [--conservative] [--db PATH] [--json]
  goalkernel goal|authority ... (see below)${GOAL_USAGE}
env: GOALKERNEL_DB (default ./.goalkernel/goalkernel.db), GOALKERNEL_FAULT (tests)`;

function out(json: boolean, value: unknown, text?: string): void {
  process.stdout.write((json || text === undefined ? JSON.stringify(value, null, 2) : text) + "\n");
}

function exitCode(sum: RunSummary): number {
  if (sum.invariantViolations.length) return 4;
  if (sum.status === "completed") return sum.rootStatus === "succeeded" ? 0 : 2;
  return 3;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd === "goal" || cmd === "authority") {
    const dbFlag = rest.indexOf("--db");
    const db = (dbFlag >= 0 ? rest[dbFlag + 1] : undefined) ?? process.env.GOALKERNEL_DB ?? ".goalkernel/goalkernel.db";
    const r = await goalCommand(() => new Kernel(new Store(db)), cmd, rest);
    process.stdout.write(JSON.stringify(r.value, null, 2) + "\n");
    return r.code;
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      config: { type: "string" }, run: { type: "string" }, "run-id": { type: "string" },
      db: { type: "string" }, slots: { type: "string" }, view: { type: "string" },
      json: { type: "boolean" }, conservative: { type: "boolean" },
    },
    strict: true,
  });
  const dbPath = values.db ?? process.env.GOALKERNEL_DB ?? ".goalkernel/goalkernel.db";
  const slots = values.slots ? Number(values.slots) : undefined;
  if (slots !== undefined && (!Number.isInteger(slots) || slots < 1)) throw new KernelError("INVALID_ARGUMENT", "--slots must be >= 1");
  const json = !!values.json;
  const need = (v: string | undefined, name: string) => {
    if (!v) throw new KernelError("INVALID_ARGUMENT", `${name} is required\n${USAGE}`);
    return v;
  };

  const kernel = new Kernel(new Store(dbPath));
  switch (cmd) {
    case "run": {
      const path = need(values.config, "--config");
      const cfg = JSON.parse(readFileSync(path, "utf8")) as RunConfig;
      const fix = (g: { requestLog?: string } | undefined) => { if (g?.requestLog && !isAbsolute(g.requestLog)) g.requestLog = resolve(dirname(path), g.requestLog); };
      if (cfg.gateway?.kind === "router") { fix(cfg.gateway.ollama); fix(cfg.gateway.anthropic); fix(cfg.gateway.claudeCode); } else fix(cfg.gateway as { requestLog?: string });
      for (const w of cfg.workspaces ?? []) if (!isAbsolute(w.source)) w.source = resolve(dirname(path), w.source);
      const runId = kernel.createRun(cfg, values["run-id"] ? { runId: values["run-id"] } : {});
      process.stderr.write(JSON.stringify({ event: "run_created", runId }) + "\n");
      const sum = await kernel.drive(runId, slots ? { slots } : {});
      out(json, sum, renderTree(sum));
      return exitCode(sum);
    }
    case "resume": {
      const sum = await kernel.resume(need(values.run, "--run"), slots ? { slots } : {});
      out(json, sum, renderTree(sum));
      return exitCode(sum);
    }
    case "cancel": {
      const sum = await kernel.cancel(need(values.run, "--run"));
      out(json, sum, renderTree(sum));
      return exitCode(sum);
    }
    case "reconcile": {
      const sum = await kernel.reconcile(need(values.run, "--run"), !!values.conservative);
      out(json, sum, renderTree(sum));
      return exitCode(sum);
    }
    case "inspect": {
      const runId = need(values.run, "--run");
      const view = (values.view ?? "tree") as View;
      if (!["tree", "ledger", "events", "calls", "metrics"].includes(view)) throw new KernelError("INVALID_ARGUMENT", "bad --view");
      const data = inspect(kernel, runId, view);
      out(json, data, view === "tree" ? renderTree(kernel.summary(runId)) : undefined);
      return 0;
    }
    default:
      process.stderr.write(USAGE + "\n");
      return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (e) => {
    process.stderr.write(`goalkernel: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  },
);
