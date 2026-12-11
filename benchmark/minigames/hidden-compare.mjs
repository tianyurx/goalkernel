#!/usr/bin/env node
// Sealed G0-vs-G1 comparison (docs/rd/preregistration-g0-g1-hidden.md).
//   node benchmark/minigames/hidden-compare.mjs run --exp hidden-v1 --systems g0,g1-clean,g1-assisted [--seeds 1,2,3] [--parallel 6]
//   node benchmark/minigames/hidden-compare.mjs report --exp hidden-v1 --baseline g0 --systems g1-clean,g1-assisted
// Everything (builds, games, reports, run DBs) stays under ~/.goalkernel-sealed/runs/<exp>.
// The report prints aggregates only: per system, per family, paired differences.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const [cmd, ...rest] = process.argv.slice(2);
const { values } = parseArgs({ args: rest, options: {
  exp: { type: 'string' }, systems: { type: 'string' }, seeds: { type: 'string', default: '1,2,3' }, parallel: { type: 'string', default: '6' },
  baseline: { type: 'string', default: 'g0' }, boot: { type: 'string', default: '10000' },
} });
const ROOT = resolve(import.meta.dirname, '../..');
const SEALED = join(homedir(), '.goalkernel-sealed');
const HIDDEN = join(SEALED, 'minigame-hidden-v1');
const RUNS = join(SEALED, 'runs', values.exp);

if (cmd === 'run') {
  mkdirSync(RUNS, { recursive: true, mode: 0o700 });
  const subsets = ['h1', 'h2'].filter((h) => existsSync(join(HIDDEN, h)));
  const jobs = values.systems.split(',').flatMap((s) => subsets.map((h) => ({ s, h })));
  // Systems run concurrently; each batch bounds its own builds. Local-model systems get 2 slots (one GPU).
  // Sequential by default (Docker on this host saturates with many concurrent builds); --concurrent to overlap.
  const runJob = ({ s, h }) => new Promise((ok) => {
    const sys = join(ROOT, 'benchmark/minigames/systems', `${s}.json`);
    const local = JSON.parse(readFileSync(sys, 'utf8')).models.every((m) => m.id.startsWith('ollama:'));
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(ROOT, 'benchmark/minigames/batch.mjs'),
      '--system', sys, '--tasks', join(HIDDEN, h), '--seeds', values.seeds, '--exp', `${s}-${h}`, '--root', RUNS, '--parallel', local ? '2' : values.parallel],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let n = 0;
    p.stdout.on('data', (d) => { n += String(d).split('\n').filter((l) => l.startsWith('[')).length; });
    p.on('close', (code) => { console.log(`${s} ${h}: ${n} builds finished (exit ${code})`); ok(); });
  });
  // Systems run side by side (same host conditions, fair build times); hidden subsets one after another.
  for (const h of subsets) await Promise.all(jobs.filter((j) => j.h === h).map(runJob));
  console.log('run complete (results sealed)');
} else if (cmd === 'report') {
  const load = (s) => ['h1', 'h2'].flatMap((h) => {
    const f = join(RUNS, `${s}-${h}`, 'results.jsonl');
    return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  });
  // Latest non-infra row per (task, seed); infra failures counted separately.
  const index = (rows) => {
    const m = new Map(); let infra = 0;
    for (const r of rows) { if (r.infra) { infra++; continue; } m.set(`${r.task}#${r.seed}`, r); }
    return { m, infra };
  };
  const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const summary = (s) => {
    const { m, infra } = index(load(s));
    const rows = [...m.values()];
    const q = rows.map((r) => r.Q ?? 0);
    const qual = rows.filter((r) => r.qualified).length;
    const hours = rows.reduce((a, r) => a + (r.buildSeconds ?? 0), 0) / 3600;
    const usd = rows.reduce((a, r) => a + (r.cashUsd ?? 0) + (r.subscriptionListUsd ?? 0), 0);
    const fam = {};
    for (const r of rows) (fam[r.family ?? '?'] ??= []).push(r.Q ?? 0);
    return {
      system: s, builds: rows.length, infraFailures: infra, meanQ: mean(q), qualified: qual, qualifiedRate: rows.length ? qual / rows.length : null,
      qualifiedPerBuildHour: hours ? qual / hours : null, listUsdTotal: usd, listUsdPerQualified: qual ? usd / qual : null,
      meanBuildSeconds: mean(rows.map((r) => r.buildSeconds ?? 0)),
      perFamilyMeanQ: Object.fromEntries(Object.entries(fam).map(([k, v]) => [k, Math.round(mean(v))])), _m: m,
    };
  };
  const base = summary(values.baseline);
  const out = { experiment: values.exp, preregistration: 'docs/rd/preregistration-g0-g1-hidden.md', baseline: strip(base), comparisons: [] };
  for (const s of values.systems.split(',')) {
    const g = summary(s);
    const keys = [...g._m.keys()].filter((k) => base._m.has(k));
    const d = keys.map((k) => (g._m.get(k).Q ?? 0) - (base._m.get(k).Q ?? 0));
    // Paired bootstrap over (task, seed) pairs, deterministic PRNG.
    let x = 0x9e3779b9; const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const B = Number(values.boot), bs = [];
    for (let b = 0; b < B; b++) { let t = 0; for (let i = 0; i < d.length; i++) t += d[Math.floor(rnd() * d.length)]; bs.push(t / d.length); }
    bs.sort((a, b) => a - b);
    const ci = d.length ? [bs[Math.floor(0.025 * B)], bs[Math.floor(0.975 * B)]] : [null, null];
    const improved = d.length > 0 && ci[0] > 0 && (g.qualifiedRate ?? 0) >= (base.qualifiedRate ?? 0) && (g.qualifiedPerBuildHour ?? 0) >= (base.qualifiedPerBuildHour ?? 0);
    out.comparisons.push({ ...strip(g), pairedBuilds: d.length, meanQDiff: mean(d), meanQDiffCI95: ci, verdict: improved ? 'IMPROVED (all preregistered conditions hold)' : 'NOT SHOWN' });
  }
  console.log(JSON.stringify(out, null, 2));
} else {
  console.error('usage: hidden-compare.mjs run|report ...'); process.exit(2);
}
function strip(s) { const { _m, ...r } = s; return r; }
