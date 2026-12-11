#!/usr/bin/env node
// Model review of game feel (rubric feel-judge-v0, DRAFT; quality-v1). A model that is not
// the builder sees the harness screenshots (chromium, normal motion), the brief, and the
// automatic sound/gameplay measurements, and scores four criteria 1–5. It never sees code.
// Runs through the local `claude` CLI login (subscription); each call's list-price
// equivalent is appended to .goalkernel/subscription-spend.jsonl and counts toward
// GOALKERNEL_SUB_CAP_USD, like every other Claude Code call.
//   node benchmark/minigames/judge-feel.mjs --eval DIR --brief FILE [--model sonnet]
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { SUB_SPEND_LOG, subCapMicro, subSpentMicro } from '../../src/model/claude-code.ts';

export const FEEL_JUDGE_RUBRIC = 'feel-judge-v0';
const CRITERIA = ['visual_appeal', 'feedback', 'sound', 'fun'];
const SHOTS = ['chromium-start.png', 'chromium-feel-mid.png', 'chromium-won-1.png', 'chromium-feel-level2.png', 'chromium-final.png'];
const PROMPT = `You are an independent reviewer of small mobile web games for a casual-games app. You get screenshots of ONE game in play order, its design brief, and automatic measurements of its sound and gameplay (you cannot hear or play it). Score each criterion 1 (very poor) to 5 (excellent). Be strict and concrete; 3 means "acceptable but forgettable".
- visual_appeal: attractive, cohesive art direction; would look good in an app store screenshot. Default browser styling is at most 2.
- feedback: from the screenshots, can a player see what each action did (highlights, change of state, progress, win moment)? Is the win screen rewarding?
- sound: from the measurements: does every action have a sound, is there variety, a distinct win sound, mute control, silence when hidden? No sound at all is 1.
- fun: would a player want to keep playing? Use the gameplay measurements (random play should not win; difficulty should rise; real choices per move) plus the visible design of the puzzle.
Reply with JSON only: {"visual_appeal":n,"feedback":n,"sound":n,"fun":n,"top_fix":"<= 25 words, the single change that would most improve the game","notes":"<= 40 words"}`;

function summarize(feel) {
  if (!feel) return 'No measurements (feel probe did not run).';
  const s = feel.sound ?? {}, g = feel.gameplay ?? {};
  const lv = (g.levels ?? []).map((x) => `L${x.level}: reference ${x.refLen} moves, random wins ${Math.round(100 * x.randomWinRate)}%${x.spamWins || x.cycleWins ? ', mindless tapping wins' : ''}`).join('; ');
  return [
    `SOUND: ${s.any ? `${s.events} sound events; ${Math.round(100 * (s.coverage ?? 0))}% of state-changing actions made a sound; ${s.variety} distinct sounds; distinct win sound: ${s.winDistinct ? 'yes' : 'no'}; mute control: ${s.mute?.found ? (s.mute.works ? 'works' : 'present but does not silence') : 'none'}; stops when app hidden: ${s.suspendsWhenHidden ? 'yes' : 'no'}; sound before first touch: ${s.soundsBeforeGesture ? 'yes (bad)' : 'no'}` : 'no sound at all'}.`,
    `GAMEPLAY: random-play win rate after level 1: ${Math.round(100 * (1 - (g.skillGap ?? 0)))}%; difficulty rises: ${Math.round(100 * (g.curve ?? 0))}%; trivial strategy wins: ${g.trivial ? 'yes' : 'no'}; average choices per move: ${g.branching ?? '?'}. ${lv}`,
  ].join('\n');
}

function runClaude(model, content, timeoutMs = 180_000) {
  return new Promise((resolveP, reject) => {
    const p = spawn('claude', ['-p', '--model', model, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--tools', '', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '', '--effort', 'low'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('judge timed out')); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { if (err.length < 2000) err += d; });
    p.on('close', () => {
      clearTimeout(t);
      const result = out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((x) => x?.type === 'result');
      if (!result) return reject(new Error(`no result from claude: ${err.slice(0, 300)}`));
      resolveP(result);
    });
    p.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');
  });
}

export async function judgeFeel({ evalDir, brief, model = 'sonnet' }) {
  const names = SHOTS.filter((n) => existsSync(join(evalDir, n)));
  if (!names.length) return { rubric: FEEL_JUDGE_RUBRIC, model, score: null, reason: 'no screenshots (game did not load)' };
  if (subSpentMicro() >= subCapMicro()) return { rubric: FEEL_JUDGE_RUBRIC, model, score: null, reason: 'subscription cap reached' };
  const report = existsSync(join(evalDir, 'report.json')) ? JSON.parse(readFileSync(join(evalDir, 'report.json'), 'utf8')) : {};
  const content = [
    ...names.map((n) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: readFileSync(join(evalDir, n)).toString('base64') } })),
    { type: 'text', text: `${PROMPT}\n\nScreenshots in order: ${names.join(', ')}.\n\nMEASUREMENTS:\n${summarize(report.feel)}\n\nBRIEF:\n${brief}` },
  ];
  const t0 = Date.now();
  const r = await runClaude(model, content);
  const micro = Math.round((r.total_cost_usd ?? 0) * 1e6);
  appendFileSync(SUB_SPEND_LOG, JSON.stringify({ attemptId: `judge-feel-${Date.now()}`, micro, at: new Date().toISOString(), kind: 'judge-feel', model }) + '\n');
  let s = {};
  try { s = JSON.parse(String(r.result ?? '').replace(/^```(json)?|```$/gm, '').trim()); } catch { /* unparsable → null score */ }
  const vals = CRITERIA.map((c) => Number(s[c])).filter((x) => Number.isFinite(x) && x >= 1 && x <= 5);
  const score = vals.length === CRITERIA.length ? Math.round(((vals.reduce((a, b) => a + b, 0) / vals.length - 1) / 4) * 100) : null;
  return {
    rubric: FEEL_JUDGE_RUBRIC, model, screenshots: names, criteria: Object.fromEntries(CRITERIA.map((c) => [c, s[c] ?? null])),
    topFix: s.top_fix ?? null, notes: s.notes ?? null, score, listUsd: micro / 1e6,
    inputTokens: r.usage?.input_tokens ?? null, outputTokens: r.usage?.output_tokens ?? null, seconds: (Date.now() - t0) / 1000,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { eval: { type: 'string' }, brief: { type: 'string' }, model: { type: 'string' } } });
  console.log(JSON.stringify(await judgeFeel({ evalDir: values.eval, brief: readFileSync(values.brief, 'utf8'), ...(values.model ? { model: values.model } : {}) }), null, 2));
}
