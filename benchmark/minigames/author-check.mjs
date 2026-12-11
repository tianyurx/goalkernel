#!/usr/bin/env node
// Calibrate one task directory before it may enter the dev or hidden set.
// Everything runs in the verified browser container (container.mjs).
//   node benchmark/minigames/author-check.mjs <taskDir> [--json]
// Requires: brief.txt, task.mjs, reference.html, mutants/*.html (>= 3).
// Pass = reference qualifies twice with identical case results, every mutant
// fails at least one case, and the task has >= 4 task-specific cases.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { evaluateInContainer } from './container.mjs';

const dir = resolve(process.argv[2] ?? '');
const problems = [];
for (const f of ['brief.txt', 'task.mjs', 'reference.html']) if (!existsSync(join(dir, f))) problems.push(`missing ${f}`);
const mutants = existsSync(join(dir, 'mutants')) ? readdirSync(join(dir, 'mutants')).filter((f) => f.endsWith('.html')).sort() : [];
if (mutants.length < 3) problems.push(`need >= 3 mutants, found ${mutants.length}`);
if (problems.length) { console.log(JSON.stringify({ ok: false, problems }, null, 2)); process.exit(1); }

// Scratch stays next to the task (inside a sealed tree for hidden tasks), never in a shared temp dir.
const scratch = join(dir, '..', '.scratch', basename(dir) + '-' + Date.now());
mkdirSync(scratch, { recursive: true });
const vec = (r) => (r.results ?? []).map((x) => `${x.engine}|${x.description}|${x.ok}`).join('\n');
const ref1 = evaluateInContainer({ taskDir: dir, candidate: join(dir, 'reference.html'), out: join(scratch, 'ref1') });
const ref2 = evaluateInContainer({ taskDir: dir, candidate: join(dir, 'reference.html'), out: join(scratch, 'ref2') });
if (!ref1.qualified) problems.push(`reference fails: ${(ref1.results ?? []).filter((x) => !x.ok).map((x) => `${x.engine} ${x.description}: ${x.detail}`).join(' || ') || ref1.error}`);
if (vec(ref1) !== vec(ref2)) problems.push('reference results differ between two runs (flaky case)');
const taskCases = (ref1.results ?? []).filter((x) => x.engine === 'chromium' && x.description.startsWith('task: ')).length;
if (taskCases < 4) problems.push(`only ${taskCases} task-specific cases (need >= 4)`);
const mutantRows = mutants.map((m) => {
  const r = evaluateInContainer({ taskDir: dir, candidate: join(dir, 'mutants', m), out: join(scratch, 'mut-' + m) });
  if (r.qualified) problems.push(`mutant ${m} is not caught`);
  return { mutant: m, passed: r.passed, total: r.total, caught: !r.qualified };
});
const hash = (f) => createHash('sha256').update(readFileSync(join(dir, f))).digest('hex');
const summary = {
  ok: problems.length === 0, task: ref1.task, family: ref1.family, difficulty: ref1.difficulty,
  reference: { passed: ref1.passed, total: ref1.total, seconds: ref1.seconds }, taskCases, mutants: mutantRows, problems,
  sha256: { brief: hash('brief.txt'), task: hash('task.mjs'), reference: hash('reference.html') },
  checkedAt: new Date().toISOString(),
};
writeFileSync(join(dir, 'calibration.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
process.exitCode = summary.ok ? 0 : 1;
