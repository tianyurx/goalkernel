#!/usr/bin/env node
// Measured model speed from every request log under .goalkernel/experiments
// (*.ollama.jsonl, *.cc.jsonl, *.anthropic.jsonl). Writes the numbers into
// benchmark/minigames/models.json (latencyP50Ms + measured block) so agents that
// list models see real speed, not prose. Re-run any time; numbers drift with host load.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); const s = statSync(p); if (s.isDirectory()) walk(p); else if (/\.(ollama|cc|anthropic)\.jsonl$|^(cc|ollama)\.jsonl$/.test(n)) files.push(p); } };
walk(join(ROOT, '.goalkernel/experiments'));
const by = {};
for (const f of files) for (const l of readFileSync(f, 'utf8').split('\n')) {
  if (!l) continue;
  const r = JSON.parse(l);
  if (!r.usage || !r.wallMs) continue;
  (by[r.modelId] ??= []).push({ out: r.usage.outputTokens, inp: r.usage.inputTokens, ms: r.wallMs });
}
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const models = JSON.parse(readFileSync(join(ROOT, 'benchmark/minigames/models.json'), 'utf8'));
for (const m of models) {
  const c = by[m.id] ?? [];
  const big = c.filter((x) => x.out >= 500);
  m.latencyP50Ms = med(c.map((x) => x.ms));
  m.measured = {
    calls: c.length, at: new Date().toISOString().slice(0, 10),
    outputTokPerSecP50: big.length ? Math.round(med(big.map((x) => x.out / (x.ms / 1000)))) : null,
    wallSecondsP50: m.latencyP50Ms ? Math.round(m.latencyP50Ms / 1000) : null,
    wallSecondsP90: c.length ? Math.round([...c.map((x) => x.ms)].sort((a, b) => a - b)[Math.floor(c.length * 0.9)] / 1000) : null,
    caveat: 'host shared with other jobs; includes queueing and model load time',
  };
  console.log(m.id.padEnd(40), JSON.stringify(m.measured));
}
writeFileSync(join(ROOT, 'benchmark/minigames/models.json'), JSON.stringify(models, null, 2) + '\n');
