// Tool registry and artifact store (§7.2, §9 execution/). `artifact.put` runs
// inside the syscall transaction and only writes content-addressed blobs.
// Workspace tools are effects: authorized and planned in the transaction, run
// outside it (container or host-side file service), recorded afterwards.
// Isolated tools fail closed when no isolation backend is configured.
import { fail } from "../protocol/errors.ts";
import { type Schema, sha256 } from "../protocol/schema.ts";
import type { SyscallError } from "../protocol/types.ts";
import type { SandboxRequest } from "./sandbox.ts";
import { DEFAULT_BROWSER_IMAGE, DEFAULT_BUNDLE, browserCheck } from "./browser-check.ts";
import { posix } from "node:path";
import { archiveAppend, archiveRead, checkSystem, devTaskIds, readTrace, runDevBench } from "./bench-tools.ts";
import { readFileSync } from "node:fs";
import { type Changeset, type Manifest, WorkspaceError, apply, diff } from "./workspace.ts";
import { type Store, event, newId } from "../store/db.ts";
import type { AgentRow, Ctx } from "../kernel/ctx.ts";

export type ToolOutput = { status: "ok" | "error"; summary: string; artifacts?: string[]; data?: unknown };

/** What an effect produces. Artifacts are stored by the kernel when the result is recorded. */
export type EffectOutput =
  | { ok: true; status: "ok" | "error"; summary: string; data?: unknown; newArtifacts?: { name: string; content: string }[] }
  | { ok: false; code: SyscallError["code"]; message: string };

/** Planned in the syscall transaction (authorization done), executed outside it. */
export type EffectPlan = { worker: string | null; run: (signal: AbortSignal) => Promise<EffectOutput> };

export type WorkspaceBinding = { scopeId: string; dir: string; access: "read" | "write"; base: Manifest };

export type ToolDef = {
  id: string;
  description: string;
  inputSchema: Schema;
  /** Upper bound on the tool's own charge in microUSD; tools without one never enter a hard budget catalog. */
  maxCharge: number;
  /** Needs input.scopeId bound to the caller with at least this access. */
  workspace?: "read" | "write";
  /** Runs in the isolated executor (fails closed without one). */
  isolated?: boolean;
  /** In-transaction tool with no effect outside the database. */
  run?: (ctx: Ctx, agent: AgentRow, input: Record<string, unknown>) => ToolOutput;
  /** Effectful tool: plan inside the transaction, run outside it. */
  plan?: (ctx: Ctx, agent: AgentRow, input: Record<string, unknown>, ws: WorkspaceBinding | null) => EffectPlan;
};

export const MAX_ARTIFACT_BYTES = 256 * 1024;

export function putArtifact(ctx: Ctx, agent: AgentRow, name: string, content: string): string {
  const bytes = Buffer.from(content, "utf8");
  if (bytes.length > MAX_ARTIFACT_BYTES) fail("QUOTA_EXCEEDED", "artifact too large");
  const digest = sha256(bytes);
  ctx.s.run("INSERT OR IGNORE INTO blobs (digest, size, bytes) VALUES (?,?,?)", digest, bytes.length, bytes);
  const id = newId("art");
  ctx.s.run(
    "INSERT INTO artifacts (id, run_id, digest, name, size, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
    id, ctx.runId, digest, name, bytes.length, agent.id, ctx.now(),
  );
  grantArtifact(ctx.s, id, agent.id, "kernel");
  event(ctx.s, ctx.runId, agent.id, "artifact.created", { artifactId: id, digest, size: bytes.length, name });
  return id;
}

export function hasArtifactAccess(s: Store, artifactId: string, agentId: string): boolean {
  return !!s.get("SELECT 1 AS x FROM artifact_access WHERE artifact_id = ? AND agent_id = ?", artifactId, agentId);
}

export function grantArtifact(s: Store, artifactId: string, agentId: string, by: string): void {
  s.run("INSERT OR IGNORE INTO artifact_access (artifact_id, agent_id, granted_by) VALUES (?,?,?)", artifactId, agentId, by);
}

const scope: Schema = { type: "string", minLength: 1, maxLength: 64, pattern: "^[A-Za-z0-9_-]+$" };
const relPath: Schema = { type: "string", minLength: 1, maxLength: 1024 };

function container(ctx: Ctx, agent: AgentRow, ws: WorkspaceBinding, req: SandboxRequest, readOnly: boolean): EffectPlan {
  const sb = ctx.sandbox;
  if (!sb) fail("UNAVAILABLE", "isolation backend not available; failing closed");
  const name = `ak-${ctx.runId}-${newId("w")}`.replace(/[^A-Za-z0-9_.-]/g, "-");
  return {
    worker: name,
    run: async (signal) => {
      const r = await sb.run(req, {
        name, signal, labels: { "goalkernel.run": ctx.runId, "goalkernel.agent": agent.id },
        mount: { dir: ws.dir, readOnly: readOnly || ws.access === "read" },
      });
      if (!r.ok) return { ok: false, code: r.code as SyscallError["code"], message: r.message };
      return { ok: true, status: "ok", summary: req.op, data: r.value };
    },
  };
}

/** Keep tool results small: counts, every failing check name (short), first few details. */
function compactFailures(r: { passed: number; total: number; failures: { engine: string; check: string; detail: string }[] }) {
  return {
    passed: r.passed, total: r.total,
    failingChecks: [...new Set(r.failures.map((f) => f.check.slice(0, 90)))].slice(0, 40),
    firstFailures: r.failures.slice(0, 5).map((f) => ({ engine: f.engine, check: f.check.slice(0, 90), detail: f.detail.slice(0, 240) })),
  };
}

export const TOOLS: Record<string, ToolDef> = {
  "artifact.put": {
    id: "artifact.put",
    description: "Store text as a content-addressed artifact owned by you.",
    maxCharge: 0,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["name", "content"],
      properties: {
        name: { type: "string", minLength: 1, maxLength: 200 },
        content: { type: "string", maxLength: MAX_ARTIFACT_BYTES },
      },
    },
    run: (ctx, agent, input) => {
      const id = putArtifact(ctx, agent, input.name as string, input.content as string);
      return { status: "ok", summary: `stored ${String(input.name)}`, artifacts: [id] };
    },
  },
  "files.read": {
    id: "files.read", description: "Read a file from your copy of a granted workspace.", maxCharge: 0, workspace: "read", isolated: true,
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId", "path"], properties: { scopeId: scope, path: relPath } },
    plan: (ctx, a, input, ws) => container(ctx, a, ws!, { op: "read", path: input.path as string }, true),
  },
  "files.list": {
    id: "files.list", description: "List a directory in your copy of a granted workspace.", maxCharge: 0, workspace: "read", isolated: true,
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId"], properties: { scopeId: scope, path: relPath } },
    plan: (ctx, a, input, ws) => container(ctx, a, ws!, { op: "list", ...(input.path ? { path: input.path as string } : {}) }, true),
  },
  "files.write": {
    id: "files.write", description: "Create or replace a text file in your copy of a writable workspace.", maxCharge: 0, workspace: "write", isolated: true,
    inputSchema: {
      type: "object", additionalProperties: false, required: ["scopeId", "path", "content"],
      properties: { scopeId: scope, path: relPath, content: { type: "string", maxLength: 1024 * 1024 } },
    },
    plan: (ctx, a, input, ws) => container(ctx, a, ws!, { op: "write", path: input.path as string, content: input.content as string }, false),
  },
  "project.test": {
    id: "project.test", description: "Run the deployment's test command against your copy of a workspace, isolated and offline.", maxCharge: 0, workspace: "read", isolated: true,
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId"], properties: { scopeId: scope } },
    plan: (ctx, a, _input, ws) => {
      const sb = ctx.sandbox;
      if (!sb) fail("UNAVAILABLE", "isolation backend not available; failing closed");
      const inner = container(ctx, a, ws!, { op: "test", cmd: sb.cfg.testCommand, timeoutMs: sb.cfg.timeoutMs, maxLogBytes: sb.cfg.maxLogBytes }, true);
      return {
        worker: inner.worker,
        run: async (signal) => {
          const r = await inner.run(signal);
          if (!r.ok) return r;
          const v = r.data as { exitCode: number | null; timedOut: boolean; pass: number | null; fail: number | null; log: string; durationMs: number; logTruncated: boolean };
          const passed = v.exitCode === 0 && !v.timedOut;
          return {
            ok: true,
            status: passed ? "ok" : "error",
            summary: v.timedOut ? "tests timed out" : passed ? `tests passed (${v.pass ?? "?"})` : `tests failed (${v.fail ?? "?"} failing, exit ${v.exitCode})`,
            data: { exitCode: v.exitCode, timedOut: v.timedOut, pass: v.pass, fail: v.fail, durationMs: v.durationMs, logTruncated: v.logTruncated },
            newArtifacts: [{ name: "test-log.txt", content: v.log }],
          };
        },
      };
    },
  },
  "game.check": {
    id: "game.check",
    description: "Self-check a game HTML file in your workspace against the shared contract only (loads at level 1, layout, snapshot copy, storage failure, random-tap robustness) in an isolated browser on chromium and webkit. It does not know the brief's rules.",
    maxCharge: 0, workspace: "read", isolated: true,
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId"], properties: { scopeId: scope, path: relPath } },
    plan: (ctx, a, input, ws) => {
      if (!ctx.sandbox) fail("UNAVAILABLE", "isolation backend not available; failing closed");
      const rel = posix.normalize(String(input.path ?? "game.html"));
      if (rel.startsWith("..") || rel.startsWith("/")) fail("INVALID_ARGUMENT", "path escapes the workspace");
      const file = `${ws!.dir}/${rel}`;
      return {
        worker: null,
        run: async (signal) => {
          let r;
          try {
            r = await browserCheck({ image: DEFAULT_BROWSER_IMAGE, bundleDir: DEFAULT_BUNDLE, quick: true }, file, { "goalkernel.run": ctx.runId, "goalkernel.agent": a.id }, signal);
          } catch (e) {
            return { ok: false, code: "UNAVAILABLE", message: (e as Error).message };
          }
          const ok = r.passed === r.total;
          return { ok: true, status: ok ? "ok" : "error", summary: `self-check ${r.passed}/${r.total}`, data: compactFailures(r) };
        },
      };
    },
  },
  "game.test": {
    id: "game.test",
    description: "Run YOUR OWN test module (a .mjs file you wrote in your workspace from the brief) against your game in an isolated browser (quick mode: chromium, 2.5 s waits; the final independent evaluation also uses webkit). Module format (exact):\n" +
      "export default { id: 'x', storageKey: '<brief key>', initial: { /* exact fresh benchState() */ },\n" +
      "  solution: [ ['[data-cell=\"1\"]', '[data-cell=\"2\"]'], /* level 2 */ [...] ],   // one array of CSS selectors per level, tapped in order\n" +
      "  cases: [ ['undo restores', async (h) => { await h.tap('[data-cell=\"1\"]'); await h.tap('#undo'); h.assert.deepEqual(await h.state(), { /* exact */ }); }],\n" +
      "           ['bad save falls back', async (h) => { h.assert.deepEqual(await h.state(), { /* fresh */ }); }, { save: 'not json' }] ] }\n" +
      "Every h.* call is async: always await it. Helpers: state(), tap(sel), tapForce(sel), play([sel...]), next(), nextBlocked(), layout(), read(), reload(), act({key, focus}), assert, page. Selectors are CSS (ids cannot start with a digit). Common checks (fresh start, every level winnable by solution, reload, corrupt save, blocked storage, random taps) run too. Returns pass count, failing check names and the first failures.",
    maxCharge: 0, workspace: "read", isolated: true,
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId", "testPath"], properties: { scopeId: scope, testPath: relPath, gamePath: relPath } },
    plan: (ctx, a, input, ws) => {
      if (!ctx.sandbox) fail("UNAVAILABLE", "isolation backend not available; failing closed");
      const rel = (p: unknown, d: string) => {
        const r = posix.normalize(String(p ?? d));
        if (r.startsWith("..") || r.startsWith("/")) fail("INVALID_ARGUMENT", "path escapes the workspace");
        return `${ws!.dir}/${r}`;
      };
      const game = rel(input.gamePath, "game.html");
      const test = rel(input.testPath, "");
      return {
        worker: null,
        run: async (signal) => {
          let r;
          try {
            r = await browserCheck({ image: DEFAULT_BROWSER_IMAGE, bundleDir: DEFAULT_BUNDLE, quick: true }, game, { "goalkernel.run": ctx.runId, "goalkernel.agent": a.id }, signal, test);
          } catch (e) {
            return { ok: false, code: "UNAVAILABLE", message: (e as Error).message };
          }
          return { ok: true, status: r.passed === r.total ? "ok" : "error", summary: `own tests ${r.passed}/${r.total}`, data: compactFailures(r) };
        },
      };
    },
  },
  "bench.dev": {
    id: "bench.dev",
    description: "R&D: score a production-system definition (a JSON file in your workspace: {id, description, models, initialModel, tools, maxTurnsPerAgent, deadlineMinutes, numCtx, instructions}) by building the PUBLIC dev games with it and evaluating them independently. Optional tasks: subset of dev task ids (default all); seeds: up to 3 (default [1]). Builds run in parallel. Returns per-task qualified, cases passed, quality Q (F functional, V visual, P playability), build time, tokens and failing checks. Slow: minutes per task.",
    maxCharge: 0, workspace: "read", isolated: true,
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId", "systemPath"], properties: { scopeId: scope, systemPath: relPath, tasks: { type: "array", maxItems: 20, items: { type: "string", maxLength: 64 } }, seeds: { type: "array", maxItems: 3, items: { type: "integer", minimum: 1, maximum: 9 } } } },
    plan: (ctx, a, input, ws) => {
      if (!ctx.sandbox) fail("UNAVAILABLE", "isolation backend not available; failing closed");
      const r = posix.normalize(String(input.systemPath));
      if (r.startsWith("..") || r.startsWith("/")) fail("INVALID_ARGUMENT", "path escapes the workspace");
      const file = `${ws!.dir}/${r}`;
      let def: unknown;
      try { def = JSON.parse(readFileSync(file, "utf8")); } catch (e) { fail("INVALID_ARGUMENT", `cannot read system JSON: ${(e as Error).message}`); }
      const grant = JSON.parse(ctx.s.get<{ grant_json: string }>("SELECT g.grant_json FROM grants g JOIN agents ag ON ag.grant_id = g.id WHERE ag.id = ?", a.id)!.grant_json) as { modelIds: string[] };
      const sys = checkSystem(def, grant.modelIds);
      const all = devTaskIds();
      const tasks = (input.tasks as string[] | undefined) ?? all;
      for (const t of tasks) if (!all.includes(t)) fail("INVALID_ARGUMENT", `unknown dev task ${t}; available: ${all.join(", ")}`);
      const exp = `meta-${ctx.runId}-${sys.id}-${Date.now()}`;
      return {
        worker: null,
        run: async (signal) => {
          try {
            const rows = await runDevBench(file, tasks, exp, signal, (input.seeds as number[] | undefined) ?? [1]);
            archiveAppend(sys, readFileSync(file, "utf8"), exp, rows, `${ctx.runId}/${a.id}`);
            const q = rows.filter((x) => x.qualified).length;
            const v1 = rows.some((x) => x.Q1 !== undefined);
            const mean = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null; };
            return {
              ok: true, status: "ok", summary: `${sys.id}: ${q}/${rows.length} qualified, mean Q ${mean(rows.map((x) => x.Q))}${v1 ? `, mean Q1 ${mean(rows.map((x) => x.Q1 ?? null))} (S ${mean(rows.map((x) => x.S ?? null))}, G ${mean(rows.map((x) => x.G ?? null))}, J ${mean(rows.map((x) => x.J ?? null))})` : ""}`,
              data: {
                system: sys.id, experiment: exp, qualified: q, tasks: rows.length, meanQ: mean(rows.map((x) => x.Q)),
                ...(v1 ? { rubric: "quality-v1-draft: Q1 = 0.20F + 0.10P + 0.20G(gameplay) + 0.15S(sound) + 0.15V(visual) + 0.20J(model feel review)", meanQ1: mean(rows.map((x) => x.Q1 ?? null)) } : {}),
                listUsd: Math.round(rows.reduce((s, x) => s + (x.subscriptionListUsd ?? 0), 0) * 100) / 100,
                rows: rows.map((x) => ({ task: x.task, qualified: x.qualified, passed: x.passed, total: x.total, Q: x.Q, F: x.F, V: x.V, P: x.P,
                  ...(v1 ? { Q1: x.Q1, S: x.S, G: x.G, J: x.J, topFix: x.feelJudge?.topFix ?? null } : {}),
                  buildSeconds: Math.round(x.buildSeconds), outputTokens: x.outputTokens, failures: x.failures.slice(0, 6) })),
              },
            };
          } catch (e) {
            return { ok: false, code: "UNAVAILABLE", message: (e as Error).message };
          }
        },
      };
    },
  },
  "bench.trace": {
    id: "bench.trace",
    description: "R&D: read the full trace of one public dev build: kind 'game' (the HTML the builder produced), 'failures' (every failing independent check with detail), or 'transcript' (the builder's whole conversation: its reasoning, tool calls and tool results). experiment is the name bench.dev returned (or an earlier dev experiment such as g0-dev-v1). Also kind 'archive' (ignores the other fields except experiment) returns every scored system variant so far.",
    maxCharge: 0,
    inputSchema: { type: "object", additionalProperties: false, required: ["experiment", "kind"], properties: { experiment: { type: "string", maxLength: 128 }, task: { type: "string", maxLength: 64 }, seed: { type: "integer", minimum: 1, maximum: 9 }, kind: { enum: ["game", "failures", "transcript", "archive"] } } },
    run: (ctx, _a, input) => {
      // GOALKERNEL_TRACE_SCOPE=own (clean-room R&D): only this run's experiments plus the listed baselines.
      const own = process.env.GOALKERNEL_TRACE_SCOPE === "own";
      const allow = (process.env.GOALKERNEL_TRACE_ALLOW ?? "g0-dev-v1").split(",");
      if (input.kind === "archive") {
        const v = archiveRead() as { by?: string }[];
        return { status: "ok", summary: "archive", data: { variants: (own ? v.filter((x) => String(x.by ?? "").startsWith(ctx.runId)) : v).slice(-50) } };
      }
      const exp = String(input.experiment);
      if (own && !exp.startsWith(`meta-${ctx.runId}-`) && !allow.includes(exp)) fail("DENIED", "this run may only read its own experiments and the baseline");
      const text = readTrace(String(input.experiment), String(input.task ?? ""), Number(input.seed ?? 1), input.kind as "game" | "failures" | "transcript");
      return { status: "ok", summary: `${input.kind} ${input.task} s${input.seed ?? 1}`, data: { text } };
    },
  },
  "workspace.diff": {
    id: "workspace.diff", description: "Package your changes to a workspace (vs. your starting baseline) as a changeset artifact.", maxCharge: 0, workspace: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId"], properties: { scopeId: scope } },
    plan: (_ctx, a, _input, ws) => ({
      worker: null,
      run: async () => {
        try {
          const cs = diff(ws!.dir, ws!.base, ws!.scopeId, a.id);
          return {
            ok: true, status: "ok", summary: `${cs.changes.length} changed file(s)`,
            data: { changed: cs.changes.map((c) => ({ path: c.path, kind: c.baseDigest === null ? "added" : c.newDigest === null ? "deleted" : "modified" })) },
            newArtifacts: [{ name: `${ws!.scopeId}.changeset.json`, content: JSON.stringify(cs) }],
          };
        } catch (e) {
          if (e instanceof WorkspaceError) return { ok: false, code: "INVALID_ARGUMENT", message: e.message };
          throw e;
        }
      },
    }),
  },
  "workspace.apply": {
    id: "workspace.apply", description: "Apply a changeset artifact to your copy of a workspace. All-or-nothing; conflicts are reported, never merged silently.", maxCharge: 0, workspace: "write",
    inputSchema: { type: "object", additionalProperties: false, required: ["scopeId", "artifactId"], properties: { scopeId: scope, artifactId: { type: "string", maxLength: 128 } } },
    plan: (ctx, a, input, ws) => {
      const artifactId = input.artifactId as string;
      if (!hasArtifactAccess(ctx.s, artifactId, a.id)) fail("DENIED", `no access to artifact ${artifactId}`);
      const row = ctx.s.get<{ bytes: Uint8Array }>(
        "SELECT b.bytes FROM artifacts a JOIN blobs b ON b.digest = a.digest WHERE a.id = ? AND a.run_id = ?", artifactId, ctx.runId,
      );
      if (!row) fail("INVALID_ARGUMENT", "unknown artifact");
      let cs: Changeset;
      try { cs = JSON.parse(Buffer.from(row.bytes).toString("utf8")) as Changeset; } catch { fail("INVALID_ARGUMENT", "artifact is not a changeset"); }
      if (cs.scopeId !== ws!.scopeId) fail("INVALID_ARGUMENT", `changeset is for scope ${cs.scopeId}`);
      return {
        worker: null,
        run: async () => {
          try {
            const r = apply(ws!.dir, cs);
            if (r.conflicts.length) {
              return { ok: false, code: "CONFLICT", message: `conflicts: ${r.conflicts.map((c) => c.path).join(", ")}; nothing was applied` };
            }
            return { ok: true, status: "ok", summary: `applied ${r.applied.length} file(s)`, data: r };
          } catch (e) {
            if (e instanceof WorkspaceError) return { ok: false, code: "INVALID_ARGUMENT", message: e.message };
            throw e;
          }
        },
      };
    },
  },
};
