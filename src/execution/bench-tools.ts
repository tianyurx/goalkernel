// bench.dev: score a production-system definition (JSON in the caller's
// workspace) on the PUBLIC dev tasks. This is the R&D instrument that lets a
// system develop its successor (DESIGN §24 bootstrap). Hidden tasks are never
// reachable from here: the task directory is fixed to benchmark/minigames/tasks.
// Priced models are accepted only under the host-wide paid cap, which every
// builder run's Anthropic gateway enforces (builder runs are separate kernel
// runs, so their spend is fenced by that cap, not by this run's ledger).
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join, resolve } from "node:path";
import { fail } from "../protocol/errors.ts";
import { paidCapMicro } from "../model/anthropic.ts";
import { lineageCommit } from "./lineage.ts";

const ROOT = resolve(import.meta.dirname, "../..");
export const DEV_TASKS = join(ROOT, "benchmark/minigames/tasks");
const BUILDER_TOOLS = new Set(["files.write", "files.read", "files.list", "game.check", "game.test"]);

export type SystemDef = {
  id: string; description?: string; models: { id: string; inputMicroUsdPerMTok: number; outputMicroUsdPerMTok: number }[];
  initialModel: { modelId: string; effort: string; maxOutputTokens: number }; tools: string[]; maySpawn?: boolean;
  maxTurnsPerAgent: number; deadlineMinutes: number; numCtx?: number; adaptCalls?: boolean; instructions: string; parent?: string;
};

export function devTaskIds(): string[] {
  return readdirSync(DEV_TASKS).filter((d) => { try { return JSON.parse(readFileSync(join(DEV_TASKS, d, "calibration.json"), "utf8")).ok === true; } catch { return false; } }).sort();
}

/** Throws INVALID_ARGUMENT / DENIED for anything outside the R&D envelope. */
export function checkSystem(def: unknown, allowedModels: string[]): SystemDef {
  const s = def as SystemDef;
  if (!s || typeof s !== "object" || typeof s.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(s.id)) fail("INVALID_ARGUMENT", "system.id must match ^[a-z0-9-]{1,40}$");
  if (!Array.isArray(s.models) || !s.models.length) fail("INVALID_ARGUMENT", "system.models required");
  for (const m of s.models) {
    if (!allowedModels.includes(m.id)) fail("DENIED", `model ${m.id} is not in your grant`);
    if ((m.inputMicroUsdPerMTok !== 0 || m.outputMicroUsdPerMTok !== 0) && paidCapMicro() === 0) fail("DENIED", `model ${m.id} has a price and no host-wide paid cap is set (GOALKERNEL_PAID_CAP_USD)`);
  }
  if (!s.models.some((m) => m.id === s.initialModel?.modelId)) fail("INVALID_ARGUMENT", "initialModel must be one of system.models");
  if (!Array.isArray(s.tools) || s.tools.some((t) => !BUILDER_TOOLS.has(t))) fail("DENIED", `builder tools must be a subset of ${[...BUILDER_TOOLS].join(", ")}`);
  if (s.maySpawn) fail("DENIED", "builder delegation is not enabled in this envelope");
  if (!(s.maxTurnsPerAgent >= 1 && s.maxTurnsPerAgent <= 32)) fail("INVALID_ARGUMENT", "maxTurnsPerAgent must be 1..32");
  if (!(s.deadlineMinutes >= 1 && s.deadlineMinutes <= 45)) fail("INVALID_ARGUMENT", "deadlineMinutes must be 1..45");
  if (typeof s.instructions !== "string" || s.instructions.length > 8000) fail("INVALID_ARGUMENT", "instructions must be a string of at most 8000 chars");
  return s;
}

export type BenchRow = {
  task: string; qualified: boolean; passed: number; total: number; Q: number | null; F: number; V: number | null; P: number; buildSeconds: number; outputTokens: number; failures: string[];
  // quality-v1 (GOALKERNEL_RUBRIC=v1): sound, gameplay, model feel review, composite, and the reviewer's top fix.
  S?: number; G?: number; J?: number | null; Q1?: number | null; subscriptionListUsd?: number; feelJudge?: { topFix?: string | null } | null;
};

/** Runs the parallel batch (one produce.mjs per task × seed); resolves with the rows. */
export function runDevBench(systemFile: string, tasks: string[], expName: string, signal: AbortSignal, seeds: number[] = [1]): Promise<BenchRow[]> {
  const expRoot = join(ROOT, ".goalkernel/experiments");
  const parallel = process.env.GOALKERNEL_BENCH_PARALLEL ?? "6";
  return new Promise((ok, no) => {
    const p = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(ROOT, "benchmark/minigames/batch.mjs"),
      "--system", systemFile, "--tasks", DEV_TASKS, "--only", tasks.join(","), "--seeds", seeds.join(","), "--exp", expName, "--root", expRoot, "--parallel", parallel],
      { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"], detached: true });
    let err = "";
    p.stderr.on("data", (d: Buffer) => { if (err.length < 4000) err += d.toString(); });
    // Kill the whole batch (its produce children too) on abort.
    const onAbort = () => { try { process.kill(-p.pid!, "SIGTERM"); } catch { /* gone */ } };
    signal.addEventListener("abort", onAbort);
    p.on("close", (code) => {
      signal.removeEventListener("abort", onAbort);
      const f = join(expRoot, expName, "results.jsonl");
      if (!existsSync(f)) return no(new Error(`bench produced no results (exit ${code}) ${err.slice(-400)}`));
      ok(readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as BenchRow));
    });
  });
}

export const ARCHIVE = join(ROOT, ".goalkernel/archive/systems.jsonl");

/** DGM-style archive: every scored variant, with its parent, kept for later parent selection. */
export function archiveAppend(sys: SystemDef, rawJson: string, experiment: string, rows: BenchRow[], by: string): void {
  mkdirSync(join(ROOT, ".goalkernel/archive"), { recursive: true });
  const mean = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const entry = {
    at: new Date().toISOString(), by, system: sys.id, parent: sys.parent ?? null,
    defSha256: createHash("sha256").update(rawJson).digest("hex"), experiment,
    tasks: rows.length, qualified: rows.filter((r) => r.qualified).length, meanQ: mean(rows.map((r) => r.Q)),
    ...(rows.some((r) => r.Q1 !== undefined) ? { meanQ1: mean(rows.map((r) => r.Q1 ?? null)), meanS: mean(rows.map((r) => r.S ?? null)), meanG: mean(rows.map((r) => r.G ?? null)), meanJ: mean(rows.map((r) => r.J ?? null)) } : {}),
    meanBuildSeconds: mean(rows.map((r) => r.buildSeconds)),
    perTask: Object.fromEntries(rows.map((r) => [r.task, { Q: r.Q, passed: r.passed, total: r.total, qualified: r.qualified, ...(r.Q1 !== undefined ? { Q1: r.Q1, S: r.S, G: r.G, J: r.J } : {}) }])),
  };
  appendFileSync(ARCHIVE, JSON.stringify(entry) + "\n");
  try {
    lineageCommit(sys.id, sys.parent ?? null, rawJson, entry, `${sys.id}: ${entry.qualified}/${entry.tasks} qualified, mean Q ${entry.meanQ === null ? "-" : Math.round(entry.meanQ)} (${experiment}, by ${by})`);
  } catch { /* lineage is a convenience view; the archive file is the record */ }
}

export function archiveRead(): unknown[] {
  return existsSync(ARCHIVE) ? readFileSync(ARCHIVE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}

/** Read-only trace access for R&D (Meta-Harness style): a built game, its failing checks, or the builder transcript.
 * Only public dev experiments under .goalkernel/experiments; sealed hidden runs live elsewhere and are unreachable. */
export function readTrace(experiment: string, task: string, seed: number, kind: "game" | "failures" | "transcript"): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,120}$/i.test(experiment) || !/^[a-z0-9-]{1,64}$/.test(task) || !Number.isInteger(seed)) fail("INVALID_ARGUMENT", "bad trace id");
  const expDir = join(ROOT, ".goalkernel/experiments", experiment);
  const shard = join(expDir, "shards", `${task}.s${seed}`);
  const base = existsSync(shard) ? shard : expDir;
  const resultsFile = join(base, "results.jsonl");
  if (!existsSync(resultsFile)) fail("INVALID_ARGUMENT", `no results for ${experiment}`);
  const row = readFileSync(resultsFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as BenchRow & { seed: number; runId: string | null })
    .filter((r) => r.task === task && r.seed === seed).pop();
  if (!row) fail("INVALID_ARGUMENT", `no row for ${task} seed ${seed}`);
  const cap = (s: string) => (s.length > 60_000 ? s.slice(0, 60_000) + `\n[... ${s.length - 60_000} more chars]` : s);
  if (kind === "game") {
    const f = join(base, `${task}.s${seed}.game.html`);
    return existsSync(f) ? cap(readFileSync(f, "utf8")) : "(no game produced)";
  }
  if (kind === "failures") {
    const f = join(base, "eval", `${task}.s${seed}`, "report.json");
    if (!existsSync(f)) return JSON.stringify(row.failures);
    const r = JSON.parse(readFileSync(f, "utf8")) as { results: { engine: string; description: string; ok: boolean; detail?: string }[] };
    return cap(JSON.stringify(r.results.filter((x) => !x.ok).map((x) => ({ engine: x.engine, check: x.description, detail: (x.detail ?? "").slice(0, 600) })), null, 1));
  }
  if (!row.runId) return "(no run)";
  const db = new DatabaseSync(join(base, "runs.db"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT c.role AS role, c.body_json AS body FROM context_entries c JOIN agents a ON a.id = c.agent_id WHERE a.run_id = ? ORDER BY a.depth, c.agent_id, c.seq").all(row.runId) as { role: string; body: string }[];
    return cap(rows.map((r) => `### ${r.role}\n${r.body.slice(0, 4000)}`).join("\n\n"));
  } finally { db.close(); }
}
