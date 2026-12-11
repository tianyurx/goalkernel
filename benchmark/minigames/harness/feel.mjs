// Feel probes (quality-v1 draft): sound S and gameplay G, measured automatically.
// They never change passed/total/qualified; they add report.feel. Opt-in (--feel)
// so the preregistered quality-v0 comparison stays byte-identical in what it scores.
//
// Sound: an init script records every Web Audio source start (oscillator, buffer,
// constant), HTMLMediaElement.play, AudioContext suspend/resume/close, gain values,
// and the time of the first user gesture. No audio device is needed.
// Gameplay: bots replay the reference line to reach each level, then play
// random / spam / cycle strategies; the reference line is the "skilled" player.
import assert from 'node:assert/strict';

export const FEEL_VERSION = 'feel-v0-draft';

/** Runs in the page before any game script. */
export function audioProbe() {
  const log = { starts: [], media: [], ctx: [], maxGain: 0, gesture: null };
  Object.defineProperty(window, '__akAudio', { value: log });
  const now = () => performance.now();
  for (const ev of ['pointerdown', 'touchstart', 'keydown', 'mousedown']) {
    addEventListener(ev, () => { if (log.gesture === null) log.gesture = now(); }, { capture: true });
  }
  const S = window.AudioScheduledSourceNode?.prototype;
  if (S?.start) {
    const orig = S.start;
    S.start = function (...a) {
      log.starts.push({ t: now(), kind: this.constructor?.name ?? 'source', wave: this.type ?? null, freq: this.frequency ? Math.round(this.frequency.value) : null });
      return orig.apply(this, a);
    };
  }
  const P = window.AudioParam?.prototype;
  if (P) {
    const track = (v) => { if (Number.isFinite(v) && v > log.maxGain) log.maxGain = v; };
    const d = Object.getOwnPropertyDescriptor(P, 'value');
    // Only gain params matter for loudness; frequency params are large by nature.
    const isGain = (p) => p.__akGain === true;
    if (d?.set) Object.defineProperty(P, 'value', { ...d, set(v) { if (isGain(this)) track(v); return d.set.call(this, v); } });
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime']) {
      const o = P[m];
      if (o) P[m] = function (v, ...r) { if (isGain(this)) track(v); return o.call(this, v, ...r); };
    }
    const G = window.GainNode?.prototype;
    const BC = window.BaseAudioContext?.prototype;
    if (BC?.createGain) {
      const cg = BC.createGain;
      BC.createGain = function (...a) { const g = cg.apply(this, a); try { Object.defineProperty(g.gain, '__akGain', { value: true }); } catch { /* */ } return g; };
    }
    void G;
  }
  const AC = window.AudioContext?.prototype;
  if (AC) for (const m of ['suspend', 'resume', 'close']) {
    const o = AC[m];
    if (o) AC[m] = function (...a) { log.ctx.push({ t: now(), op: m }); return o.apply(this, a); };
  }
  const M = window.HTMLMediaElement?.prototype;
  if (M?.play) {
    const o = M.play;
    M.play = function (...a) { log.media.push({ t: now(), src: String(this.currentSrc || this.src).slice(0, 40) }); return o.apply(this, a); };
  }
}

const sig = (s) => `${s.kind}:${s.wave ?? ''}:${s.freq === null ? '' : Math.round(s.freq / 20) * 20}`;
const EXCLUDE = '#next, #mute, [data-ak-ignore]';

async function audioLog(page) { return page.evaluate(() => JSON.parse(JSON.stringify(window.__akAudio ?? null))); }

/** Sound probe on a fresh page. h = harness helpers. */
export async function soundProbe(h, task) {
  const { page } = h;
  await page.waitForTimeout(800);
  const pre = await audioLog(page);
  assert.ok(pre, 'audio probe installed');
  const beforeGesture = pre.starts.length + pre.media.length;
  // Play level 1 action by action, recording sounds that follow each state change.
  const perAction = [];
  const line = task.solution[0];
  let prev = JSON.stringify(await h.state());
  for (let i = 0; i < line.length; i++) {
    const b = await audioLog(page);
    await h.act(line[i]);
    await page.waitForTimeout(250);
    const log = await audioLog(page);
    const s = await h.state();
    const now = JSON.stringify(s);
    const newStarts = log.starts.slice(b.starts.length);
    perAction.push({ changed: now !== prev, sounds: newStarts.length + log.media.length - b.media.length, sigs: [...new Set(newStarts.map(sig))], won: h.won(s) });
    if (i === Math.floor(line.length / 2) && h.shot) await h.shot('feel-mid').catch(() => {});
    prev = now;
  }
  const changed = perAction.filter((a) => a.changed);
  const coverage = changed.length ? changed.filter((a) => a.sounds > 0).length / changed.length : 0;
  const winStep = perAction.find((a) => a.won);
  const normalSigs = new Set(perAction.filter((a) => !a.won).flatMap((a) => a.sigs));
  const winDistinct = !!winStep && winStep.sounds > 0 && (winStep.sigs.some((x) => !normalSigs.has(x)) || winStep.sounds >= 3);
  const afterPlay = await audioLog(page);
  const variety = new Set(afterPlay.starts.map(sig)).size + (afterPlay.media.length ? 1 : 0);
  // Mute: #mute (or a button labelled mute/sound) silences later actions.
  let mute = { found: false, works: false };
  const muteSel = await page.evaluate(() => {
    if (document.querySelector('#mute')) return '#mute';
    const b = [...document.querySelectorAll('button')].find((x) => /mute|sound|audio|sfx/i.test(`${x.id} ${x.getAttribute('aria-label') ?? ''} ${x.textContent}`));
    if (!b) return null;
    b.setAttribute('data-ak-mute', '1');
    return '[data-ak-mute="1"]';
  });
  if (muteSel) {
    mute.found = true;
    await h.tap(muteSel).catch(() => {});
    if (task.solution.length > 1) { await h.next().catch(() => {}); }
    const count = async () => { const x = await audioLog(page); return x.starts.length + x.media.length; };
    const n0 = await count();
    const l2 = task.solution[Math.min(1, task.solution.length - 1)];
    for (const a of l2.slice(0, 6)) { await h.act(a).catch(() => {}); await page.waitForTimeout(120); }
    if (h.shot) await h.shot('feel-level2').catch(() => {});
    const n1 = await count();
    mute.works = n1 - n0 === 0;
    mute.soundsWhileMuted = n1 - n0;
  }
  // Hidden page: the game should suspend or stop audio.
  const hid = await page.evaluate(async () => {
    const before = window.__akAudio.ctx.length;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 300));
    return window.__akAudio.ctx.slice(before).some((c) => c.op === 'suspend' || c.op === 'close');
  });
  const any = afterPlay.starts.length + afterPlay.media.length > 0;
  const gainOk = afterPlay.maxGain <= 1;
  const S = !any ? 0 : Math.round(
    25 * Math.min(1, coverage / 0.8) + 15 * (winDistinct ? 1 : 0) + 15 * Math.min(1, variety / 3)
    + 15 * (mute.works ? 1 : 0) + 10 * (hid ? 1 : 0) + 10 * (beforeGesture === 0 ? 1 : 0) + 10 * (gainOk ? 1 : 0));
  return { S, any, coverage: +coverage.toFixed(2), winDistinct, variety, mute, suspendsWhenHidden: hid, soundsBeforeGesture: beforeGesture, maxGain: +afterPlay.maxGain.toFixed(2), events: afterPlay.starts.length + afterPlay.media.length };
}

function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

async function choices(page) {
  return page.evaluate((ex) => [...document.querySelectorAll('button')].filter((b) => {
    const r = b.getBoundingClientRect();
    return r.width && r.height && getComputedStyle(b).visibility === 'visible' && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !b.matches(ex);
  }).length, EXCLUDE);
}

/** Tap the k-th enabled, visible, non-meta button. */
async function tapChoice(page, k) {
  const loc = page.locator(`button:visible:not(${EXCLUDE.replaceAll(', ', '):not(')})`);
  const n = await loc.count();
  if (!n) return false;
  const b = loc.nth(k % n);
  if (await b.isDisabled().catch(() => true)) return false;
  await b.tap({ timeout: 1200 }).catch(() => {});
  return true;
}

/**
 * Gameplay probe. newPage() returns fresh helpers at level 1 (fresh context).
 * For each level >= 1: random bot (3 seeds), spam bot (same first choice), cycle bot.
 */
export async function gameplayProbe(newPage, task, { seeds = 3, maxLevels = 4 } = {}) {
  const L = Math.min(task.solution.length, maxLevels);
  const levels = [];
  let branchSum = 0, branchN = 0;
  for (let lv = 0; lv < L; lv++) {
    const refLen = task.solution[lv].filter((a) => !a.wait).length;
    const budget = Math.max(12, refLen * 3);
    const runBot = async (kind, seed) => {
      const { h, close } = await newPage();
      try {
        for (let i = 0; i < lv; i++) { await h.play(task.solution[i]); await h.next(); }
        if (kind === 'ref') {
          for (const a of task.solution[lv]) { const c = await choices(h.page); branchSum += c; branchN++; await h.act(a); }
          return h.won(await h.state());
        }
        const r = rng(seed * 7919 + lv);
        for (let i = 0; i < budget; i++) {
          const n = await choices(h.page);
          if (!n) break;
          const k = kind === 'spam' ? 0 : kind === 'cycle' ? i : Math.floor(r() * n);
          await tapChoice(h.page, k);
          const s = await h.state();
          if (h.won(s)) return true;
          if (s.status === 'lost') return false;
        }
        return false;
      } catch { return false; } finally { await close(); }
    };
    const ref = await runBot('ref', 0);
    let rw = 0;
    for (let s = 1; s <= seeds; s++) if (await runBot('random', s)) rw++;
    const spam = await runBot('spam', 0);
    const cycle = await runBot('cycle', 0);
    levels.push({ level: lv + 1, refLen, refWins: ref, randomWinRate: +(rw / seeds).toFixed(2), spamWins: spam, cycleWins: cycle });
  }
  const later = levels.slice(1).length ? levels.slice(1) : levels;
  const skillGap = 1 - later.reduce((a, x) => a + x.randomWinRate, 0) / later.length;
  const pairs = levels.slice(1).map((x, i) => [levels[i], x]);
  const rising = pairs.length ? pairs.filter(([a, b]) => b.refLen >= a.refLen && b.randomWinRate <= a.randomWinRate && (b.refLen > a.refLen || b.randomWinRate < a.randomWinRate)).length / pairs.length : 0;
  const curve = pairs.length ? (0.7 * rising + 0.3 * (levels.at(-1).refLen > levels[0].refLen ? 1 : 0)) : 0;
  const trivial = later.some((x) => x.spamWins || x.cycleWins);
  const branching = branchN ? branchSum / branchN : 0;
  const G = Math.round(40 * skillGap + 25 * curve + 20 * (trivial ? 0 : 1) + 15 * Math.min(1, Math.max(0, branching - 1) / 3));
  return { G, skillGap: +skillGap.toFixed(2), curve: +curve.toFixed(2), trivial, branching: +branching.toFixed(1), levels };
}
