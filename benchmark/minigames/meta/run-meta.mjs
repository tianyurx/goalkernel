#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// AI-native R&D run: an GoalKernel run whose agents develop the next production
// system (G1) themselves. They get a goal, public dev tasks, prior data and two
// instruments (bench.dev, bench.trace) — no prescribed architecture, model
// routing or search algorithm. Everything they write is data (system JSON, skill
// text); no candidate code runs on the host.
//   node benchmark/minigames/meta/run-meta.mjs --exp meta-g1-v1 [--model cc:sonnet] [--hours 5]
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Store } from '../../../src/store/db.ts';
import { Kernel } from '../../../src/kernel/kernel.ts';

const { values } = parseArgs({ options: { exp: { type: 'string' }, model: { type: 'string', default: 'cc:sonnet' }, hours: { type: 'string', default: '5' }, clean: { type: 'boolean' }, turns: { type: 'string', default: '90' } } });
const ROOT = resolve(import.meta.dirname, '../../..');
const P = join(ROOT, 'benchmark/minigames');
const expDir = join(ROOT, '.goalkernel/experiments', values.exp);
mkdirSync(expDir, { recursive: true });

// ---- seed workspace (public material only) ----
const ws = join(expDir, 'seed-workspace');
mkdirSync(join(ws, 'briefs'), { recursive: true });
mkdirSync(join(ws, 'systems'), { recursive: true });
mkdirSync(join(ws, 'prior'), { recursive: true });
const devTasks = readdirSync(join(P, 'tasks')).filter((d) => existsSync(join(P, 'tasks', d, 'calibration.json'))).sort();
for (const t of devTasks) cpSync(join(P, 'tasks', t, 'brief.txt'), join(ws, 'briefs', `${t}.txt`));
cpSync(join(P, 'tasks/COMMON.txt'), join(ws, 'COMMON.txt'));
cpSync(join(P, 'systems/g0.json'), join(ws, 'systems/g0.json'));
// --clean: clean-room R&D. Only G0 and its own results; no human-made candidates.
if (!values.clean) for (const f of ['g1a.json', 'g1k.json']) cpSync(join(P, 'systems', f), join(ws, 'prior', f));
const models = JSON.parse(readFileSync(join(P, 'models.json'), 'utf8'));
writeFileSync(join(ws, 'MODELS.json'), JSON.stringify(models, null, 2));
// Prior results (summaries; full traces via bench.trace).
const summarize = (exp) => {
  const f = join(ROOT, '.goalkernel/experiments', exp, 'results.jsonl');
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => ({
    experiment: exp, system: r.system, task: r.task, seed: r.seed, qualified: r.qualified, passed: r.passed, total: r.total, Q: r.Q, F: r.F, V: r.V, P: r.P,
    buildSeconds: Math.round(r.buildSeconds ?? 0), outputTokens: r.outputTokens, infra: !!r.infra, failures: (r.failures ?? []).slice(0, 4),
  }));
};
const prior = values.clean ? summarize('g0-dev-v1') : [...summarize('g0-dev-v1'), ...summarize('smoke-g1a-2'), ...summarize('smoke-g1k-1'), ...summarize('smoke-g1k-2')];
writeFileSync(join(ws, 'prior/results.json'), JSON.stringify(prior, null, 1));

const GOAL = `# Goal: develop G1, a better mini-game production system

You are the research and development team for an automated mini-game production system.
A production system is a JSON definition (see systems/g0.json, the frozen baseline G0) that the
GoalKernel turns into a builder agent: it receives COMMON.txt + one task brief and must deliver
game.html. Your job is to design, test and deliver G1: a system that produces better games than G0.

## How G1 will be judged (not by you)
After you finish, G0 and your G1 are run on UNSEEN tasks (a sealed hidden set with different
mechanics), same resource limits, and scored by an independent evaluator:
- quality Q = 0.4 F (independent functional checks on chromium + webkit) + 0.3 V (independent visual judge)
  + 0.3 P (playability: completable, robust to random taps, responsive). Passing your own tests is not quality.
- qualified-game rate (all independent checks pass),
- speed: qualified games per hour of build time,
- cost: list-price-equivalent USD per qualified game (subscription models are logged at list price).
So prefer changes that generalise across game mechanics; do not tune to the dev tasks' specific rules.

## What you may change
Anything expressible in the system JSON: which models (MODELS.json) and efforts, the builder's
instructions (methods, checklists, skills written as text), which builder tools (files.write/read/list,
game.check, game.test), turn limits, deadline, numCtx, adaptCalls. You may create several variants, keep
a lineage ("parent" field), and combine ideas. Nothing is prescribed: not the model routing, not the
method, not how you search.

## Instruments
- bench.dev {scopeId:"rd", systemPath, tasks?, seeds?}: builds the public dev games with a system and
  evaluates them independently (parallel; ~10-20 min for all tasks). Every result is archived.
- bench.trace {experiment, task, seed, kind}: full traces of any dev build — 'game', 'failures',
  'transcript' (the builder's whole conversation) — and kind 'archive' for all scored variants so far.
- files.* in workspace "rd". Public material: COMMON.txt, briefs/, systems/g0.json, prior/ (${values.clean ? 'G0 results on dev tasks' : 'earlier attempts and their results: g1a = local model + self-tests; g1k = Haiku + self-tests'}).
- You may delegate (spawn) parallel lines of investigation to child agents.

## Limits
- Usage is capped host-wide (list-price equivalent). Haiku is ~20x cheaper than Sonnet per token.
- Each bench.dev call costs real time; seeds vary a lot, so do not over-read one run.
- Dev tasks available now: ${devTasks.join(', ')} (more may appear).

## Deliverable
Write final/g1.json (your chosen G1, valid for bench.dev) and final/REPORT.md (what you tried, the
evidence for each decision, what failed, and what you would try next), then exit.
`;
writeFileSync(join(ws, 'GOAL.md'), GOAL);

// ---- run ----
const store = new Store(join(expDir, 'runs.db'));
const kernel = new Kernel(store);
const catalog = models.map(({ note, ...m }) => m);
const tools = ['files.write', 'files.read', 'files.list', 'bench.dev', 'bench.trace'];
const deadline = new Date(Date.now() + Number(values.hours) * 3600_000).toISOString().replace(/\.\d+Z$/, 'Z');
const cfg = {
  run: {
    projectId: 'goalkernel-rd', objective: GOAL + '\nStart by reading GOAL.md, MODELS.json and prior/results.json in workspace "rd".',
    workspaceSnapshotId: 'rd-seed',
    requestedGrant: {
      toolIds: tools, modelIds: catalog.map((m) => m.id), workspace: [{ scopeId: 'rd', access: 'write' }],
      memory: 'none', mayDraftSkill: false, maySpawn: true, maxEffort: 'high', maxDepthRemaining: 1, maxDirectChildren: 4,
      maxOutputTokens: 32000, deadlineAt: deadline,
    },
    budget: '1000000', initialModel: { modelId: values.model, effort: 'medium', maxOutputTokens: 16000 },
  },
  taskFamily: 'goalkernel:rd-minigames',
  workspaces: [{ scopeId: 'rd', source: ws }],
  sandbox: { backend: 'docker', image: 'node:22-bookworm-slim', timeoutMs: 60_000 },
  policy: { slots: 4, toolIds: tools, maxTurnsPerAgent: Number(values.turns), maxDepth: 1 },
  models: catalog,
  gateway: { kind: 'router', ollama: { kind: 'ollama', requestLog: join(expDir, 'ollama.jsonl'), numCtx: 65536, adaptCalls: true, timeoutMs: 20 * 60_000 },
    claudeCode: { kind: 'claude-code', requestLog: join(expDir, 'cc.jsonl'), timeoutMs: 15 * 60_000 } },
};
const runId = kernel.createRun(cfg);
writeFileSync(join(expDir, 'run.json'), JSON.stringify({ runId, startedAt: new Date().toISOString(), model: values.model, deadline }, null, 2));
console.log(`meta run ${runId} → ${expDir}`);
const sum = await kernel.drive(runId, { slots: 4 });
console.log(JSON.stringify(sum));
const wsRow = store.get("SELECT dir FROM workspace_bases WHERE run_id = ? AND scope_id = 'rd' ORDER BY created_at LIMIT 1", runId);
if (wsRow && existsSync(join(wsRow.dir, 'final'))) { cpSync(join(wsRow.dir, 'final'), join(expDir, 'final'), { recursive: true }); console.log('final/ harvested'); }
