#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// Production runner: one GoalKernel run per task for a given system definition,
// then an independent evaluation of the produced game.html in the verified
// browser container. Records tokens, time, turns, retries and the full report.
//   node benchmark/minigames/produce.mjs --system benchmark/minigames/systems/g0.json --tasks DIR [--only id,id] --exp NAME [--root DIR]
// Builders only ever see tasks/COMMON.txt + <task>/brief.txt. Verifier code,
// reference solutions and mutants are never placed in a workspace.
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Store } from '../../src/store/db.ts';
import { Kernel } from '../../src/kernel/kernel.ts';
import { computeMetrics } from '../../src/economics/metrics.ts';
import { readOllamaLog } from '../../src/model/ollama.ts';
import { evaluateInContainer } from './container.mjs';
import { judge } from './judge-visual.mjs';
import { quality, qualityV1 } from './quality.mjs';
import { judgeFeel } from './judge-feel.mjs';

const { values } = parseArgs({ options: {
  system: { type: 'string' }, tasks: { type: 'string' }, only: { type: 'string' }, exp: { type: 'string' }, root: { type: 'string' },
  sandboxImage: { type: 'string' }, seeds: { type: 'string' },
} });
const SEEDS = (values.seeds ?? '7').split(',').map(Number);
const sys = JSON.parse(readFileSync(values.system, 'utf8'));
const tasksDir = resolve(values.tasks);
const COMMON = readFileSync(resolve(import.meta.dirname, 'tasks/COMMON.txt'), 'utf8');
// quality-v1 (GOALKERNEL_RUBRIC=v1): builders also get the sound/visual/gameplay addendum,
// the harness runs the feel probes, and a model review scores feel. Default stays v0.
const V1 = process.env.GOALKERNEL_RUBRIC === 'v1';
const CONTRACT = V1 ? `${COMMON}\n${readFileSync(resolve(import.meta.dirname, 'tasks/COMMON-feel-v1.txt'), 'utf8')}` : COMMON;
const expDir = resolve(values.root ?? '.goalkernel/experiments', values.exp);
mkdirSync(expDir, { recursive: true });
const store = new Store(join(expDir, 'runs.db'));
const kernel = new Kernel(store);
const empty = join(expDir, 'empty-workspace');
mkdirSync(empty, { recursive: true });
const ids = readdirSync(tasksDir).filter((d) => existsSync(join(tasksDir, d, 'brief.txt')) && (!values.only || values.only.split(',').includes(d))).sort();
const SANDBOX_IMAGE = values.sandboxImage ?? 'node:22-bookworm-slim';

for (const seed of SEEDS) for (const id of ids) {
  const brief = readFileSync(join(tasksDir, id, 'brief.txt'), 'utf8');
  const log = join(expDir, `${id}.s${seed}.ollama.jsonl`);
  const alog = join(expDir, `${id}.s${seed}.anthropic.jsonl`);
  const clog = join(expDir, `${id}.s${seed}.cc.jsonl`);
  const usesApi = sys.models.some((m) => m.id.startsWith('anthropic:'));
  const usesCc = sys.models.some((m) => m.id.startsWith('cc:'));
  const paid = usesApi || usesCc;
  const olCfg = { kind: 'ollama', requestLog: log, numCtx: sys.numCtx, adaptCalls: !!sys.adaptCalls, timeoutMs: 20 * 60_000, seed };
  const objective = `${sys.instructions}\n\n=== SHARED CONTRACT ===\n${CONTRACT}\n=== BRIEF ===\n${brief}`;
  const deadline = new Date(Date.now() + sys.deadlineMinutes * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');
  const grant = {
    toolIds: sys.tools, modelIds: sys.models.map((m) => m.id), workspace: [{ scopeId: 'game', access: 'write' }],
    memory: 'none', mayDraftSkill: false, maySpawn: !!sys.maySpawn, maxEffort: 'high',
    maxDepthRemaining: sys.maySpawn ? 1 : 0, maxDirectChildren: sys.maySpawn ? 4 : 0, maxOutputTokens: 32000, deadlineAt: deadline,
  };
  const cfg = {
    run: { projectId: 'minigame-bench', objective, workspaceSnapshotId: 'empty', requestedGrant: grant, budget: '1000000', initialModel: sys.initialModel },
    taskFamily: `minigame:${id}`,
    workspaces: [{ scopeId: 'game', source: empty }],
    sandbox: { backend: 'docker', image: SANDBOX_IMAGE, timeoutMs: 60_000 },
    policy: { slots: 1, toolIds: sys.tools, maxTurnsPerAgent: sys.maxTurnsPerAgent, maxDepth: sys.maySpawn ? 1 : 0 },
    models: sys.models.map(({ note, ...m }) => m),
    gateway: paid
      ? { kind: 'router', ollama: olCfg,
          ...(usesApi ? { anthropic: { kind: 'anthropic', requestLog: alog, timeoutMs: 10 * 60_000 } } : {}),
          ...(usesCc ? { claudeCode: { kind: 'claude-code', requestLog: clog, timeoutMs: 10 * 60_000 } } : {}) }
      : olCfg,
  };
  const t0 = Date.now();
  let runId = null, sum = null, error = null;
  try {
    runId = kernel.createRun(cfg);
    sum = await kernel.drive(runId, { slots: 1 });
  } catch (e) { error = String(e.message ?? e); }
  const buildSeconds = (Date.now() - t0) / 1000;
  // Harvest: the root's workspace copy.
  let produced = null;
  if (runId) {
    const ws = store.get("SELECT dir FROM workspace_bases WHERE run_id = ? AND scope_id = 'game' ORDER BY created_at LIMIT 1", runId);
    if (ws && existsSync(join(ws.dir, 'game.html'))) {
      produced = join(expDir, `${id}.s${seed}.game.html`);
      cpSync(join(ws.dir, 'game.html'), produced);
    }
  }
  const evalOut = join(expDir, 'eval', `${id}.s${seed}`);
  const ev = evaluateInContainer({ taskDir: join(tasksDir, id), candidate: produced ?? join(expDir, 'missing.html'), out: evalOut, feel: V1 });
  const visual = ev.results ? await judge({ evalDir: evalOut, brief }).catch((e) => ({ score: null, reason: String(e.message) })) : { score: null, reason: 'no report' };
  const fj = V1 && ev.results ? await judgeFeel({ evalDir: evalOut, brief }).catch((e) => ({ score: null, reason: String(e.message) })) : null;
  const q = ev.results ? (V1 ? qualityV1(ev, visual, fj) : quality(ev, visual)) : { F: 0, V: null, P: 0, Q: null };
  const paidCalls = existsSync(alog) ? readFileSync(alog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const ccCalls = existsSync(clog) ? readFileSync(clog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const calls = [...readOllamaLog(log), ...paidCalls, ...ccCalls];
  const metrics = runId ? computeMetrics(store, runId, {}) : null;
  const row = {
    system: sys.id, task: id, seed, family: ev.family, difficulty: ev.difficulty, runId, error,
    // Infrastructure failure: no model answered and nothing was produced (see docs/failures).
    infra: calls.length === 0 && !produced,
    rootStatus: sum?.rootStatus ?? null, outcome: sum?.outcome ?? null, produced: !!produced,
    passed: ev.passed ?? 0, total: ev.total ?? 0, qualified: !!ev.qualified,
    buildSeconds, evalSeconds: ev.seconds ?? null,
    modelCalls: calls.length, inputTokens: calls.reduce((a, c) => a + (c.usage?.inputTokens ?? 0), 0),
    outputTokens: calls.reduce((a, c) => a + (c.usage?.outputTokens ?? 0), 0), modelWallSeconds: calls.reduce((a, c) => a + c.wallMs, 0) / 1000,
    lengthStops: calls.filter((c) => c.doneReason === 'length' || c.stopReason === 'max_tokens').length,
    paidCalls: paidCalls.length, subscriptionCalls: ccCalls.length,
    subscriptionListUsd: ccCalls.reduce((a, c) => a + (c.listMicro ?? 0), 0) / 1e6,
    F: q.F, V: q.V, P: q.P, Q: q.Q, playability: q.playability ?? null, visualNotes: visual.notes ?? visual.reason ?? null,
    judgeTokens: (visual.inputTokens ?? 0) + (visual.outputTokens ?? 0), judgeSeconds: visual.seconds ?? null,
    ...(V1 ? { rubric: 'v1', S: q.S ?? 0, G: q.G ?? 0, J: q.J ?? null, Q1: q.Q1 ?? null, feel: ev.feel ?? null,
      feelJudge: fj ? { criteria: fj.criteria ?? null, topFix: fj.topFix ?? null, notes: fj.notes ?? fj.reason ?? null, listUsd: fj.listUsd ?? 0 } : null } : {}),
    cashUsd: paidCalls.reduce((a, c) => a + (c.micro ?? 0), 0) / 1e6, ledgerSpendMicro: metrics?.spend?.total ?? null,
    failures: (ev.results ?? []).filter((x) => !x.ok).map((x) => `${x.engine}: ${x.description}`).slice(0, 12),
    at: new Date().toISOString(),
  };
  appendFileSync(join(expDir, 'results.jsonl'), JSON.stringify(row) + '\n');
  console.log(`${id} s${seed}: ${row.qualified ? 'QUALIFIED' : 'not qualified'} ${row.passed}/${row.total} Q=${row.Q} (F${row.F} V${row.V} P${row.P})${V1 ? ` Q1=${row.Q1} (S${row.S} G${row.G} J${row.J})` : ''} build ${buildSeconds.toFixed(0)}s calls ${row.modelCalls} out ${row.outputTokens} tok${error ? ' ERROR ' + error : ''}`);
}
