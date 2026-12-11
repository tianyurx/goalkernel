#!/usr/bin/env node
// Independent visual assessment (rubric visual-v0, DRAFT). A vision model that is
// not the builder looks only at the harness screenshots and the brief, and scores
// five criteria 1–5. Functional pass rate is never an input.
//   node benchmark/minigames/judge-visual.mjs --eval DIR --brief FILE [--model qwen3.8:27b] [--repeat N]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export const VISUAL_RUBRIC = 'visual-v0';
const CRITERIA = ['state_clarity', 'readability', 'polish', 'layout', 'theme_fit'];
const PROMPT = `You are an independent visual reviewer of small mobile web games. You see screenshots of ONE game (portrait phone) and its design brief.
Score each criterion from 1 (very poor) to 5 (excellent). Judge only what is visible. Be strict: an unstyled page of default grey buttons is at most 2 on polish.
- state_clarity: can a player tell the board/game state, what is interactive, and the goal?
- readability: text size, contrast and wording are easy to read.
- polish: a cohesive, intentional visual style (colour, shape, spacing), not default browser look.
- layout: fits the screen, balanced, controls are reachable and not cramped or overlapping.
- theme_fit: visuals match the brief's theme and mood.
Reply with JSON only: {"state_clarity":n,"readability":n,"polish":n,"layout":n,"theme_fit":n,"notes":"<= 40 words"}`;

export async function judge({ evalDir, brief, model = process.env.GOALKERNEL_VISUAL_MODEL ?? 'qwen3.8:27b', baseUrl = process.env.GOALKERNEL_OLLAMA_URL ?? 'http://127.0.0.1:11434' }) {
  const names = ['chromium-start.png', 'chromium-won-1.png', 'chromium-final.png', 'webkit-start.png'].filter((n) => existsSync(join(evalDir, n)));
  if (!names.length) return { rubric: VISUAL_RUBRIC, model, score: null, reason: 'no screenshots (game did not load)' };
  const images = names.map((n) => readFileSync(join(evalDir, n)).toString('base64'));
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model, stream: false, think: false, format: 'json', options: { temperature: 0, seed: 11, num_ctx: 16384, num_predict: 400 },
      messages: [{ role: 'user', content: `${PROMPT}\n\nScreenshots in order: ${names.join(', ')}.\n\nBRIEF:\n${brief}`, images }],
    }),
  });
  const d = await res.json();
  let s;
  try { s = JSON.parse(d.message?.content ?? '{}'); } catch { s = {}; }
  const vals = CRITERIA.map((c) => Number(s[c])).filter((x) => Number.isFinite(x) && x >= 1 && x <= 5);
  const score = vals.length === CRITERIA.length ? Math.round(((vals.reduce((a, b) => a + b, 0) / vals.length - 1) / 4) * 100) : null;
  return {
    rubric: VISUAL_RUBRIC, model, screenshots: names, criteria: Object.fromEntries(CRITERIA.map((c) => [c, s[c] ?? null])), notes: s.notes ?? null, score,
    inputTokens: d.prompt_eval_count ?? 0, outputTokens: d.eval_count ?? 0, seconds: (Date.now() - t0) / 1000,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { eval: { type: 'string' }, brief: { type: 'string' }, model: { type: 'string' }, repeat: { type: 'string' } } });
  const brief = readFileSync(values.brief, 'utf8');
  const out = [];
  for (let i = 0; i < Number(values.repeat ?? 1); i++) out.push(await judge({ evalDir: values.eval, brief, ...(values.model ? { model: values.model } : {}) }));
  console.log(JSON.stringify(out.length === 1 ? out[0] : out, null, 2));
}
