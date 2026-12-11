#!/usr/bin/env node
// Parallel production batch: one produce.mjs child per (task, seed), at most
// --parallel at a time, each with its own kernel store (no shared SQLite writer).
// Evaluation containers are still bounded host-wide by the browser slot semaphore.
//
//   node benchmark/minigames/batch.mjs --system <sys.json> --tasks <dir> --only a,b --seeds 1,2,3 --exp <name> --parallel 6
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  system: { type: 'string' }, tasks: { type: 'string' }, only: { type: 'string' }, seeds: { type: 'string', default: '1,2,3' },
  exp: { type: 'string' }, parallel: { type: 'string', default: '4' }, root: { type: 'string' },
} });
const ROOT = resolve(import.meta.dirname, '../..');
const expRoot = resolve(values.root ?? join(ROOT, '.goalkernel/experiments'));
const tasksDir = resolve(values.tasks);
// Only tasks whose author-check calibration passed (ok: true).
const calibrated = (d) => { try { return JSON.parse(readFileSync(join(tasksDir, d, 'calibration.json'), 'utf8')).ok === true; } catch { return false; } };
const ids = values.only ? values.only.split(',') : readdirSync(tasksDir).filter(calibrated).sort();
const seeds = values.seeds.split(',').map(Number);
const jobs = seeds.flatMap((s) => ids.map((t) => ({ t, s })));
const expDir = join(expRoot, values.exp);
mkdirSync(join(expDir, 'shards'), { recursive: true });
writeFileSync(join(expDir, 'batch.json'), JSON.stringify({ system: values.system, tasks: ids, seeds, parallel: Number(values.parallel), startedAt: new Date().toISOString() }, null, 2));

const runOne = ({ t, s }) => new Promise((ok) => {
  const shard = `${values.exp}/shards/${t}.s${s}`;
  // Resume: a shard that already has a non-infra result is kept, not rebuilt.
  const done = join(expRoot, shard, 'results.jsonl');
  if (existsSync(done) && readFileSync(done, 'utf8').split('\n').filter(Boolean).some((l) => !JSON.parse(l).infra)) { console.log(`[resume] ${t} s${s}: kept`); return ok(); }
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(ROOT, 'benchmark/minigames/produce.mjs'),
    '--system', values.system, '--tasks', tasksDir, '--only', t, '--seeds', String(s), '--exp', shard, '--root', expRoot], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => {
    const f = join(expRoot, shard, 'results.jsonl');
    if (existsSync(f)) appendFileSync(join(expDir, 'results.jsonl'), readFileSync(f, 'utf8'));
    else appendFileSync(join(expDir, 'results.jsonl'), JSON.stringify({ system: null, task: t, seed: s, infra: true, error: `shard exited ${code} without results: ${out.slice(-300)}` }) + '\n');
    console.log(`[${new Date().toISOString().slice(11, 19)}] ${t} s${s}: ${out.trim().split('\n').pop()}`);
    ok();
  });
});

const queue = [...jobs];
await Promise.all(Array.from({ length: Math.min(Number(values.parallel), jobs.length) }, async () => {
  while (queue.length) await runOne(queue.shift());
}));
// Rebuild the experiment-level results from every shard (latest row per shard).
const rows = jobs.flatMap(({ t, s }) => { const f = join(expRoot, `${values.exp}/shards/${t}.s${s}`, 'results.jsonl'); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).slice(-1) : []; });
writeFileSync(join(expDir, 'results.jsonl'), rows.join('\n') + (rows.length ? '\n' : ''));
console.log(`done ${jobs.length} jobs → ${join(expDir, 'results.jsonl')}`);
