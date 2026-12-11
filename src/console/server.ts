// GoalKernel console C0: a read-only local web page showing every kernel
// store (experiment), its runs, the agent tree, what each agent is doing, and
// nested kernels (bench.dev builds) as subtrees. Binds 127.0.0.1 only, opens
// every SQLite store read-only, serves no external assets, and never looks at
// ~/.goalkernel-sealed (sealed hidden runs).
//   node --disable-warning=ExperimentalWarning src/console/server.ts [--port 7311]
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "../..");
const EXP = join(ROOT, ".goalkernel/experiments");
const { values } = parseArgs({ options: { port: { type: "string", default: "7311" } } });

type Agent = {
  id: string; parentId: string | null; depth: number; status: string; model: string; effort: string; turns: number;
  objective: string; exitSummary: string | null; reason: string | null; createdAt: number; terminalAt: number | null;
  inTok: number; outTok: number; modelCalls: number;
  activity: { tool: string; target: string; state: string; at: number; result: string }[];
  kernels: { experiment: string; label: string; state: string }[];
};

type AgentRow = { id: string; parent_id: string | null; depth: number; status: string; model_id: string; effort: string; turn_seq: number; objective: string; exit_summary: string | null; terminal_reason: string | null; created_at: number; terminal_at: number | null };

const safeExp = (s: string) => /^[A-Za-z0-9._-]+(\/shards\/[A-Za-z0-9._-]+)?$/.test(s) && !s.includes("..");

function open(dbFile: string): DatabaseSync | null {
  if (!existsSync(dbFile)) return null;
  try { return new DatabaseSync(dbFile, { readOnly: true }); } catch { return null; }
}

/** Top-level kernel stores (experiments with a runs.db), newest first. */
function listKernels() {
  const out: { experiment: string; mtime: number; runs: { id: string; status: string; project: string; objective: string; agents: number; createdAt: number }[]; shards: number }[] = [];
  for (const d of readdirSync(EXP)) {
    const db = open(join(EXP, d, "runs.db"));
    const shards = existsSync(join(EXP, d, "shards")) ? readdirSync(join(EXP, d, "shards")).length : 0;
    if (!db && !shards) continue;
    let runs: { id: string; status: string; project: string; objective: string; agents: number; createdAt: number }[] = [];
    if (db) {
      try {
        runs = (db.prepare("SELECT r.id, r.status, r.project_id AS project, substr(r.objective,1,160) AS objective, r.created_at AS createdAt, (SELECT count(*) FROM agents a WHERE a.run_id = r.id) AS agents FROM runs r ORDER BY r.created_at DESC").all() as never);
      } catch { /* not a kernel store */ } finally { db.close(); }
    }
    out.push({ experiment: d, mtime: statSync(join(EXP, d)).mtimeMs, runs, shards });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

function firstLine(s: string): string {
  const l = s.split("\n").map((x) => x.replace(/^#+\s*/, "").trim()).find((x) => x.length > 0) ?? "";
  return l.slice(0, 140);
}

/** Agent tree of one run in one kernel store, with activity and nested kernels. */
function runTree(experiment: string, runId: string | null) {
  const dir = join(EXP, experiment);
  const db = open(join(dir, "runs.db"));
  if (!db) return { experiment, runs: [], agents: [], shards: listShards(experiment) };
  try {
    const runs = db.prepare("SELECT id, status, project_id AS project, objective, created_at AS createdAt, finished_at AS finishedAt FROM runs ORDER BY created_at DESC").all() as { id: string; status: string; project: string; objective: string; createdAt: number; finishedAt: number | null }[];
    const run = runs.find((r) => r.id === runId) ?? runs[0];
    if (!run) return { experiment, runs: [], agents: [], shards: listShards(experiment) };
    const rows = db.prepare("SELECT id, parent_id, depth, status, model_id, effort, turn_seq, objective, exit_summary, terminal_reason, created_at, terminal_at FROM agents WHERE run_id = ? ORDER BY created_seq").all(run.id) as AgentRow[];
    const agents: Agent[] = rows.map((r) => {
      const usage = db.prepare("SELECT usage_json FROM model_turns WHERE agent_id = ? AND committed = 1").all(r.id) as { usage_json: string | null }[];
      let inTok = 0, outTok = 0;
      for (const u of usage) { if (!u.usage_json) continue; const x = JSON.parse(u.usage_json) as { inputTokens?: number; outputTokens?: number }; inTok += x.inputTokens ?? 0; outTok += x.outputTokens ?? 0; }
      const sc = db.prepare("SELECT name, args_json, state, result_json, created_at FROM syscalls WHERE agent_id = ? ORDER BY created_at DESC LIMIT 8").all(r.id) as { name: string; args_json: string; state: string; result_json: string | null; created_at: number }[];
      const activity = sc.map((s) => {
        const a = JSON.parse(s.args_json) as { toolId?: string; input?: { path?: string; systemPath?: string; kind?: string; task?: string } };
        const res = s.result_json ? JSON.parse(s.result_json) as { ok?: boolean; value?: { summary?: string }; error?: { code?: string; message?: string } } : null;
        return {
          tool: a.toolId ?? s.name, target: a.input?.path ?? a.input?.systemPath ?? [a.input?.kind, a.input?.task].filter(Boolean).join(" ") ?? "",
          state: s.result_json ? (res?.ok === false ? "error" : "done") : "running", at: s.created_at,
          result: res ? (res.ok === false ? `${res.error?.code}: ${String(res.error?.message ?? "").slice(0, 120)}` : String(res.value?.summary ?? "").slice(0, 120)) : "",
        };
      });
      // Nested kernels: every bench.dev call launches builder kernels in its own experiment.
      const bench = db.prepare("SELECT args_json, result_json FROM syscalls WHERE agent_id = ? AND json_extract(args_json,'$.toolId') = 'bench.dev' ORDER BY created_at").all(r.id) as { args_json: string; result_json: string | null }[];
      const kernels = bench.map((b) => {
        const a = JSON.parse(b.args_json) as { input?: { systemPath?: string } };
        const res = b.result_json ? JSON.parse(b.result_json) as { value?: { data?: { experiment?: string }; summary?: string } } : null;
        let exp = res?.value?.data?.experiment ?? "";
        if (!exp) { // still running: find the newest matching experiment dir
          const prefix = `meta-${run.id}-`;
          exp = readdirSync(EXP).filter((d) => d.startsWith(prefix)).sort((x, y) => statSync(join(EXP, y)).mtimeMs - statSync(join(EXP, x)).mtimeMs)[0] ?? "";
        }
        return { experiment: exp, label: `${a.input?.systemPath ?? "system"} — ${res?.value?.summary ?? "building…"}`, state: b.result_json ? "done" : "running" };
      });
      const mc = db.prepare("SELECT count(*) AS n FROM model_turns WHERE agent_id = ?").get(r.id) as { n: number };
      return {
        id: r.id, parentId: r.parent_id, depth: r.depth, status: r.status, model: r.model_id, effort: r.effort, turns: r.turn_seq,
        objective: firstLine(String(r.objective)), exitSummary: r.exit_summary, reason: r.terminal_reason, createdAt: r.created_at, terminalAt: r.terminal_at,
        inTok, outTok, modelCalls: mc.n, activity, kernels,
      };
    });
    return { experiment, run: { ...run, objective: firstLine(run.objective) }, runs: runs.map((r) => ({ id: r.id, status: r.status })), agents, shards: listShards(experiment) };
  } finally { db.close(); }
}

/** Builder kernels of a bench experiment (one store per task × seed) with their results. */
function listShards(experiment: string) {
  const sd = join(EXP, experiment, "shards");
  if (!existsSync(sd)) return [];
  return readdirSync(sd).sort().map((s) => {
    const f = join(sd, s, "results.jsonl");
    const row = existsSync(f) ? JSON.parse(readFileSync(f, "utf8").trim().split("\n").pop()!) as { qualified: boolean; passed: number; total: number; Q: number | null; buildSeconds: number; system: string } : null;
    const db = open(join(sd, s, "runs.db"));
    let status = row ? "finished" : "building";
    let agentStatus = "";
    if (db) { try { const a = db.prepare("SELECT status, turn_seq FROM agents ORDER BY created_seq LIMIT 1").get() as { status: string; turn_seq: number } | undefined; if (a) agentStatus = `${a.status}, turn ${a.turn_seq}`; } catch { /* */ } finally { db.close(); } }
    if (!row && !agentStatus) status = "queued";
    return { shard: `${experiment}/shards/${s}`, name: s, status, agentStatus, result: row ? { qualified: row.qualified, passed: row.passed, total: row.total, Q: row.Q, buildSeconds: Math.round(row.buildSeconds), system: row.system } : null };
  });
}

function transcript(experiment: string, agentId: string) {
  const db = open(join(EXP, experiment, "runs.db"));
  if (!db) return [];
  try {
    return (db.prepare("SELECT seq, role, body_json FROM context_entries WHERE agent_id = ? ORDER BY seq").all(agentId) as { seq: number; role: string; body_json: string }[])
      .map((r) => ({ seq: r.seq, role: r.role, text: r.body_json.length > 6000 ? r.body_json.slice(0, 6000) + " …" : r.body_json }));
  } finally { db.close(); }
}

function lineage() {
  const dir = join(ROOT, ".goalkernel/lineage");
  if (!existsSync(join(dir, ".git"))) return "";
  try {
    return execFileSync("git", ["log", "--all", "--graph", "--decorate", "--format=%h %d %s"], { cwd: dir, encoding: "utf8" });
  } catch { return ""; }
}

const PAGE = readFileSync(join(import.meta.dirname, "console.html"), "utf8");

createServer((req, res) => {
  const u = new URL(req.url ?? "/", "http://127.0.0.1");
  const json = (x: unknown) => { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(x)); };
  try {
    if (u.pathname === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:", "x-content-type-options": "nosniff" }); return res.end(PAGE); }
    if (u.pathname === "/api/kernels") return json(listKernels());
    if (u.pathname === "/api/tree") { const e = u.searchParams.get("exp") ?? ""; if (!safeExp(e)) throw new Error("bad exp"); return json(runTree(e, u.searchParams.get("run"))); }
    if (u.pathname === "/api/transcript") { const e = u.searchParams.get("exp") ?? ""; if (!safeExp(e)) throw new Error("bad exp"); return json(transcript(e, String(u.searchParams.get("agent")))); }
    if (u.pathname === "/api/lineage") return json({ text: lineage() });
    res.writeHead(404); res.end();
  } catch (e) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: (e as Error).message })); }
}).listen(Number(values.port), "127.0.0.1", () => console.log(`GoalKernel console: http://127.0.0.1:${values.port}/`));
