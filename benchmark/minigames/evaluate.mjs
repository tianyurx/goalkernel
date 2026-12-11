#!/usr/bin/env node
// Independent evaluation of one game file against one task, inside the verified
// browser container. Prints a `goal-evaluation` payload that an evaluator key can
// sign and hand to `goalkernel goal evaluate` (DESIGN §25).
//   node benchmark/minigames/evaluate.mjs --task benchmark/minigames/tasks/lantern-haul \
//        --candidate path/to/game.html [--goal ID --revision N] [--out DIR]
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { evaluateInContainer } from './container.mjs';

const { values } = parseArgs({ options: {
  task: { type: 'string' }, candidate: { type: 'string' }, goal: { type: 'string' }, revision: { type: 'string' }, out: { type: 'string' },
} });
if (!values.task || !values.candidate) {
  process.stderr.write('usage: evaluate.mjs --task DIR --candidate FILE [--goal ID --revision N] [--out DIR]\n');
  process.exit(2);
}
const out = values.out ?? mkdtempSync(join(tmpdir(), 'gk-eval-'));
const ev = evaluateInContainer({ taskDir: resolve(values.task), candidate: resolve(values.candidate), out });
if (!ev.results) {
  process.stderr.write(`evaluation failed: ${ev.error ?? 'no report'}\n`);
  process.exit(1);
}
// The report names the harness version that produced it (container side; nothing is imported on the host).
const rubric = ev.harness ?? 'minigame-harness';
process.stdout.write(JSON.stringify({
  kind: 'goal-evaluation', evaluationId: `eval_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
  goalId: values.goal ?? 'unbound', revision: values.revision ? Number(values.revision) : 1,
  metrics: {
    acceptance_case_rate: { value: ev.total ? ev.passed / ev.total : 0, rubricVersion: rubric },
    qualified_game_rate: { value: ev.qualified ? 1 : 0, rubricVersion: rubric },
  },
  evidence: {
    task: ev.task ?? values.task, passed: ev.passed, total: ev.total, reportDir: out,
    failures: ev.results.filter((x) => !x.ok).map((x) => `${x.engine}: ${x.description}`).slice(0, 20),
  },
  evaluatedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
}, null, 2) + '\n');
