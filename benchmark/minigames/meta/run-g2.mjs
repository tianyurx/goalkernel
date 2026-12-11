#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// AI-native R&D run: an GoalKernel run whose agents develop the next production
// system (G1) themselves. They get a goal, public dev tasks, prior data and two
// instruments (bench.dev, bench.trace) — no prescribed architecture, model
// routing or search algorithm. Everything they write is data (system JSON, skill
// text); no candidate code runs on the host.
//   node benchmark/minigames/meta/run-g2.mjs --exp meta-g2-v1 --g1exp <G1 dev bench experiment> [--hours 5]
// Bootstrap step: G1 develops G2. The R&D agent is instantiated from G1 (G1's chosen model, and G1's
// own method, verify-read-repair, applied to systems instead of games).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Store } from '../../../src/store/db.ts';
import { Kernel } from '../../../src/kernel/kernel.ts';

const { values } = parseArgs({ options: { exp: { type: 'string' }, model: { type: 'string', default: 'cc:sonnet' }, hours: { type: 'string', default: '5' }, g1exp: { type: 'string' }, turns: { type: 'string', default: '90' } } });
const ROOT = resolve(import.meta.dirname, '../../..');
const P = join(ROOT, 'benchmark/minigames');
const expDir = join(ROOT, '.goalkernel/experiments', values.exp);
mkdirSync(expDir, { recursive: true });

// ---- seed workspace (public material only) ----
const ws = join(expDir, 'seed-workspace');
for (const d of ['briefs', 'systems', 'prior']) mkdirSync(join(ws, d), { recursive: true });
const calibrated = (d) => { try { return JSON.parse(readFileSync(join(P, 'tasks', d, 'calibration.json'), 'utf8')).ok === true; } catch { return false; } };
const devTasks = readdirSync(join(P, 'tasks')).filter(calibrated).sort();
for (const t of devTasks) cpSync(join(P, 'tasks', t, 'brief.txt'), join(ws, 'briefs', `${t}.txt`));
// quality-v1 (GOALKERNEL_RUBRIC=v1, 2026-12-11): the builder contract gains the sound/visual/gameplay addendum.
const V1 = process.env.GOALKERNEL_RUBRIC === 'v1';
writeFileSync(join(ws, 'COMMON.txt'), readFileSync(join(P, 'tasks/COMMON.txt'), 'utf8') + (V1 ? '\n' + readFileSync(join(P, 'tasks/COMMON-feel-v1.txt'), 'utf8') : ''));
cpSync(join(P, 'systems/g0.json'), join(ws, 'systems/g0.json'));
cpSync(join(P, 'systems/g1-clean.json'), join(ws, 'systems/g1.json'));
const models = JSON.parse(readFileSync(join(P, 'models.json'), 'utf8'));
writeFileSync(join(ws, 'MODELS.json'), JSON.stringify(models, null, 2));
const summarize = (exp) => {
  const f = join(ROOT, '.goalkernel/experiments', exp, 'results.jsonl');
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => ({
    experiment: exp, system: r.system, task: r.task, seed: r.seed, qualified: r.qualified, passed: r.passed, total: r.total, Q: r.Q, F: r.F, V: r.V, P: r.P,
    buildSeconds: Math.round(r.buildSeconds ?? 0), outputTokens: r.outputTokens, listUsd: r.subscriptionListUsd ?? 0, infra: !!r.infra, failures: (r.failures ?? []).slice(0, 4),
  }));
};
writeFileSync(join(ws, 'prior/results.json'), JSON.stringify([...summarize('g0-dev-v1'), ...summarize(values.g1exp)], null, 1));
const g1 = JSON.parse(readFileSync(join(P, 'systems/g1-clean.json'), 'utf8'));

const GOAL = `# Goal: develop G2 from G1 (bootstrap step)

You are G1 applied to research. G1 (systems/g1.json) is a mini-game production system that an earlier
R&D run designed from the baseline G0. G1 builds games by writing them, verifying them with tools,
reading failures and repairing. Apply the same discipline to systems: write a system, verify it with
bench.dev, read the failures and traces (bench.trace), repair, and verify again. Do not deliver a
change you have not measured, and do not trust a single seed when the difference is small.

## How G2 will be judged (not by you)
G1 and your G2 run on UNSEEN tasks (a sealed hidden set with different mechanics) and are scored by an
independent evaluator:
${V1 ? `- The owner's short-term goal: fun, high-gameplay mini-games, built faster and cheaper; visuals AND sound
  both matter. Quality is quality-v1 (draft): Q1 = 0.20 F (independent functional checks, chromium + webkit)
  + 0.10 P (playability) + 0.20 G (gameplay bots: random/mindless tapping must not win, difficulty rises,
  real choices) + 0.15 S (sound probe: every action sounds, distinct win sound, working #mute, silent when
  hidden, nothing before the first touch) + 0.15 V (visual judge) + 0.20 J (independent model review of
  screenshots + measurements: visual appeal, feedback, sound, fun; it also names a top fix per game).
  COMMON.txt now includes the sound/visual/gameplay contract. prior/results.json was scored before this
  (no sound at all in any prior game), so measure G1 under v1 yourself before comparing.` : `- quality Q = 0.4 F (independent functional checks, chromium + webkit) + 0.3 V (independent visual judge)
  + 0.3 P (playability).`} Passing your own tests is not quality.
- qualified-game rate;
- speed: qualified games per build-hour (the operator cares about this: slow systems are worse systems);
- cost: list-price-equivalent USD per qualified game.
G1 already qualifies most dev games, so the headroom is in: the games it still fails, variance across
seeds, build time, cost per game, and quality beyond pass/fail (${V1 ? 'feel: art direction, feedback, sound, depth' : 'visual polish, playability'}). Prefer
changes that generalise across game mechanics; do not tune to the dev tasks' specific rules.

## What you may change
Anything expressible in the system JSON: models (MODELS.json lists measured speed per model; local models
are free but slow) and efforts, the builder's instructions (methods, checklists, skills as text), builder
tools (files.write/read/list, game.check, game.test), turn limits, deadline. Keep a lineage ("parent").

## Instruments
- bench.dev {scopeId:"rd", systemPath, tasks?, seeds?}: builds the public dev games and scores them independently
  (parallel). Every result is archived.
- bench.trace {experiment, task, seed, kind: game|failures|transcript|archive}: full traces. G1's own dev run is
  experiment "${values.g1exp}"; G0's is "g0-dev-v1".
- files.* in workspace "rd": COMMON.txt, briefs/ (dev tasks: ${devTasks.join(', ')}), systems/g0.json,
  systems/g1.json, prior/results.json. You may spawn child agents for parallel lines of investigation.

## Evidence rules (2026-12-11; these define what counts as evidence, not how to research)
1. Baseline first: before changing anything, bench G1 (systems/g1.json) on ALL dev tasks with seeds [1,2].
2. Every candidate you compare is benched on ALL dev tasks (at least seed 1). Any candidate you intend to
   deliver is benched with seeds [1,2], like the baseline.
3. Explore at least 4 genuinely different directions (for example: a separate polish pass after the tests
   pass; a different model or effort for one phase; reusable art/sound skill text; using the reviewer's
   top fixes). Record each direction, its measurements and your decision in REPORT.md.
4. Do not stop early. Stop only at the deadline, at the usage cap, or after 2 consecutive candidates fail
   to beat the best mean Q1 so far by more than seed noise (estimate noise from the baseline's two seeds).
5. Deliver the best measured system as final/g2.json. If nothing beats G1 beyond noise, say so plainly and
   deliver G1 unchanged as g2 (id "g2", parent "g1-clean"): an honest null result is acceptable.
Timing guide: a full dev bench (10 tasks) with 1 seed takes roughly 10-15 min, with 2 seeds 20-30 min, and
costs about $0.25-0.35 per game (list-price equivalent, build + review). You have several hours.

## Limits
Host-wide usage cap (list-price equivalent). The host is shared and busy; each bench.dev call takes minutes.

## Deliverable
final/g2.json (valid for bench.dev, parent "g1-clean") and final/REPORT.md (what you tried, the measured
evidence per decision, what failed, what you would try next), then exit.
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
    projectId: 'goalkernel-rd-g2', objective: GOAL + '\nStart by reading GOAL.md, MODELS.json and prior/results.json in workspace "rd".',
    workspaceSnapshotId: 'rd-seed',
    requestedGrant: {
      toolIds: tools, modelIds: catalog.map((m) => m.id), workspace: [{ scopeId: 'rd', access: 'write' }],
      memory: 'none', mayDraftSkill: false, maySpawn: true, maxEffort: 'high', maxDepthRemaining: 1, maxDirectChildren: 4,
      maxOutputTokens: 32000, deadlineAt: deadline,
    },
    budget: '1000000', initialModel: { modelId: g1.initialModel.modelId, effort: 'medium', maxOutputTokens: 16000 },
  },
  taskFamily: 'goalkernel:rd-minigames-g2',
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
