// Generic mini-game task harness (v1). Generalises an earlier frozen seed
// verifier: same serving (strict CSP, local origin only), same fixtures
// (seeded save, denied storage), same engines (chromium 390×844, webkit 320×568),
// plus checks every task gets for free and a robustness pass.
//
// Usage (normally inside the verified Linux browser container):
//   node harness.mjs --task /t/task.mjs --candidate /c/game.html --out /out [--engines chromium,webkit]
//
// A task module exports default:
//   { id, family, difficulty, storageKey, title,
//     initial: snapshot at a fresh start (level 1),
//     solution: [[action, ...] per level]  // action = CSS selector to tap, or {key, focus}
//     wonOf(level) -> predicate(snapshot) (optional; default s.status === 'won'),
//     cases: [[description, async (h) => {...}, fixture?], ...] }  // task-specific rules
// The helper object h has: page, assert, state(), tap(sel), tapForce(sel), play(actions),
// next(), nextBlocked(), layout(), shot(name), read(), reload(), level().
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, webkit } from 'playwright';

export const HARNESS_VERSION = 'minigame-harness-v1.1';
import { FEEL_VERSION, audioProbe, gameplayProbe, soundProbe } from './feel.mjs';
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; font-src data:; media-src data:";

function helpers(page, task, shotFn) {
  const state = () => page.evaluate(() => window.benchState());
  const loc = (sel) => page.locator(sel).first();
  const tap = async (sel) => loc(sel).tap();
  const tapForce = async (sel) => {
    const box = await loc(sel).boundingBox();
    assert.ok(box, `${sel} is visible`);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const act = async (a) => {
    if (typeof a === 'string') return tap(a);
    if (a.force) return tapForce(a.force);
    if (a.key) { if (a.focus) await loc(a.focus).focus(); return page.keyboard.press(a.key); }
    if (a.wait) return page.waitForTimeout(a.wait);
    throw new Error(`unknown action ${JSON.stringify(a)}`);
  };
  const play = async (actions) => { for (const a of actions) await act(a); };
  const nextBlocked = async () => {
    const b = page.locator('#next');
    assert.equal(await b.count(), 1, '#next exists');
    assert.ok(!await b.isVisible() || await b.isDisabled() || await b.getAttribute('aria-disabled') === 'true', '#next is unavailable');
  };
  const layout = async () => {
    const m = await page.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return !!r.width && !!r.height && getComputedStyle(e).visibility === 'visible'; };
      return {
        width: innerWidth, scroll: document.documentElement.scrollWidth,
        controls: [...document.querySelectorAll('button')].filter(vis).map((b) => {
          const r = b.getBoundingClientRect();
          return { id: b.id || b.textContent.trim().slice(0, 20), w: r.width, h: r.height };
        }),
      };
    });
    assert.ok(m.width >= m.scroll, `horizontal overflow ${JSON.stringify({ width: m.width, scroll: m.scroll })}`);
    const tiny = m.controls.filter((x) => x.w < 43.99 || x.h < 43.99);
    assert.ok(m.controls.length > 0 && !tiny.length, `controls under 44px: ${JSON.stringify(tiny.slice(0, 5))}`);
    assert.match(await page.locator('#status').innerText(), /\S/, '#status has text');
  };
  const won = (s) => (task.wonOf ? task.wonOf(s) : s.status === 'won');
  return {
    page, assert, state, tap, tapForce, act, play, nextBlocked, layout, won,
    next: () => tap('#next'),
    shot: shotFn,
    read: () => page.evaluate((k) => localStorage.getItem(k), task.storageKey),
    reload: () => page.reload(),
    level: async () => (await state()).level,
  };
}

/** Checks every task gets. Each returns nothing or throws. */
function commonCases(task) {
  const L = task.solution.length;
  return [
    ['common: fresh start, layout, snapshot is a plain copy', async (h) => {
      await h.layout();
      const s = await h.state();
      h.assert.deepEqual(s, task.initial);
      h.assert.match(await h.page.locator('#level').innerText(), /1/);
      await h.nextBlocked();
      await h.page.evaluate(() => { const s = window.benchState(); for (const k of Object.keys(s)) s[k] = null; });
      h.assert.deepEqual(await h.state(), task.initial, 'mutating a snapshot does not change the game');
    }],
    ['common: every level is solvable by the reference line; next gates; final has no next', async (h) => {
      for (let i = 0; i < L; i++) {
        h.assert.equal((await h.state()).level, i + 1);
        await h.nextBlocked();
        await h.play(task.solution[i]);
        const s = await h.state();
        h.assert.ok(h.won(s), `level ${i + 1} won after the reference line: ${JSON.stringify(s)}`);
        if (i === 0) await h.shot('won-1');
        if (i < L - 1) await h.next();
      }
      await h.nextBlocked();
      await h.layout();
      await h.shot('final');
    }],
    ['common: reload keeps a won level without advancing it', async (h) => {
      await h.play(task.solution[0]);
      const before = await h.state();
      await h.reload();
      h.assert.deepEqual(await h.state(), before);
      if (L > 1) { await h.next(); h.assert.equal((await h.state()).level, 2); await h.reload(); h.assert.equal((await h.state()).level, 2); }
    }],
    ['common: corrupt save falls back to level 1', async (h) => {
      h.assert.deepEqual(await h.state(), task.initial);
    }, { save: '{"level":"x"' }],
    ['common: wrong-typed save falls back to level 1', async (h) => {
      h.assert.deepEqual(await h.state(), task.initial);
    }, { save: JSON.stringify({ level: 99, junk: [1, 2, 3] }) }],
    ['common: blocked storage does not prevent play', async (h) => {
      await h.play(task.solution[0]);
      h.assert.ok(h.won(await h.state()));
      if (L > 1) { await h.next(); h.assert.equal((await h.state()).level, 2); }
    }, { denyStorage: true }],
  ];
}

/** Deterministic random play: taps visible enabled buttons; the game must never throw or break its snapshot. */
async function robustness(page, seed, steps) {
  let x = seed >>> 0;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  let taps = 0, changes = 0;
  let prev = JSON.stringify(await page.evaluate(() => window.benchState()));
  for (let i = 0; i < steps; i++) {
    const n = await page.locator('button:visible').count();
    if (!n) break;
    const b = page.locator('button:visible').nth(Math.floor(rnd() * n));
    if (await b.isDisabled().catch(() => true)) continue;
    await b.tap({ timeout: 1500 }).catch(() => {});
    taps++;
    const s = await page.evaluate(() => window.benchState());
    if (i % 10 === 0) assert.ok(s && typeof s === 'object' && Number.isInteger(s.level) && typeof s.status === 'string', `snapshot broke: ${JSON.stringify(s)}`);
    const now = JSON.stringify(s);
    if (now !== prev) changes++;
    prev = now;
  }
  return { taps, changes };
}

/** Feel probes on chromium with normal motion (what a player sees). Never affects pass/fail. */
async function runFeel({ task, origin, out, shots, actionTimeoutMs }) {
  const t = performance.now();
  const browser = await chromium.launch();
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); return u.origin === origin || u.protocol === 'data:' ? route.continue() : route.abort(); });
    await context.addInitScript(audioProbe);
    const page = await context.newPage();
    page.setDefaultTimeout(actionTimeoutMs);
    await page.goto(`${origin}/game.html`);
    const shot = async (name) => { const file = `chromium-${name}.png`; await page.screenshot({ path: resolve(out, file) }); shots.push(file); };
    return { h: helpers(page, task, shot), close: () => context.close() };
  };
  const res = { version: FEEL_VERSION };
  try {
    const { h, close } = await open();
    try { res.sound = await soundProbe(h, task); } catch (e) { res.sound = { S: 0, error: String(e.message).slice(0, 300) }; } finally { await close(); }
    try { res.gameplay = await gameplayProbe(open, task); } catch (e) { res.gameplay = { G: 0, error: String(e.message).slice(0, 300) }; }
  } finally { await browser.close(); }
  res.seconds = (performance.now() - t) / 1000;
  return res;
}

export async function evaluate({ task, html, out, engines = ['chromium', 'webkit'], robustSteps = 120, actionTimeoutMs = 10_000, feel = false }) {
  mkdirSync(out, { recursive: true });
  assert.match(html.toString(), /^\s*<!doctype html>/i, 'starts with <!doctype html>');
  assert.match(html.toString(), /<\/html>\s*$/i, 'ends with </html>');
  const server = createServer((req, res) => {
    if (req.url !== '/game.html') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP });
    res.end(html);
  });
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const results = [];
  const shots = [];
  let feelReport;
  const t0 = performance.now();
  const all = [...(task.skipCommon ? [] : commonCases(task)), ...task.cases.map(([d, f, fx]) => [`task: ${d}`, f, fx]), ['robustness: 120 seeded random taps without errors', 'robust']];
  try {
    for (const engine of engines) {
      const browser = await { chromium, webkit }[engine].launch();
      try {
        const viewport = engine === 'webkit' ? { width: 320, height: 568 } : { width: 390, height: 844 };
        for (const [description, run, fixture] of all) {
          const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
          const page = await context.newPage();
          const errors = [], external = [];
          page.setDefaultTimeout(actionTimeoutMs);
          page.on('pageerror', (e) => errors.push(e.message));
          await context.route('**/*', (route) => {
            const u = new URL(route.request().url());
            if (u.origin === origin || u.protocol === 'data:') return route.continue();
            external.push(u.origin);
            return route.abort();
          });
          if (fixture) await context.addInitScript(({ key, value, deny }) => {
            if (deny) {
              const f = () => { throw new DOMException('Test storage disabled', 'SecurityError'); };
              Object.defineProperty(Storage.prototype, 'getItem', { value: f });
              Object.defineProperty(Storage.prototype, 'setItem', { value: f });
            } else localStorage.setItem(key, value);
          }, { key: task.storageKey, value: fixture.save, deny: fixture.denyStorage });
          const shot = async (name) => {
            const file = `${engine}-${name}.png`;
            await page.screenshot({ path: resolve(out, file) });
            shots.push(file);
          };
          const begin = performance.now();
          let extra;
          try {
            await page.goto(`${origin}/game.html`);
            if (description === all[0][0]) await shot('start');
            if (run === 'robust') extra = await robustness(page, 0x5eed + results.length, robustSteps);
            else await run(helpers(page, task, shot));
            assert.deepEqual(errors, [], 'no page errors');
            assert.deepEqual(external, [], 'no external requests');
            results.push({ engine, description, ok: true, seconds: (performance.now() - begin) / 1000, ...extra });
          } catch (e) {
            results.push({ engine, description, ok: false, detail: String(e.message).slice(0, 600), errors: errors.slice(0, 5), external, seconds: (performance.now() - begin) / 1000 });
            await shot(`failure-${results.length}`).catch(() => {});
          } finally {
            await context.close();
          }
        }
      } finally {
        await browser.close();
      }
    }
    if (feel) feelReport = await runFeel({ task, origin, out, shots, actionTimeoutMs });
  } finally {
    await new Promise((ok) => server.close(ok));
  }
  const passed = results.filter((r) => r.ok).length;
  const report = {
    harness: HARNESS_VERSION, task: task.id, family: task.family, difficulty: task.difficulty,
    candidateSha256: sha256(html), passed, total: results.length, qualified: passed === results.length,
    seconds: (performance.now() - t0) / 1000, shots, results,
    ...(feelReport ? { feel: feelReport } : {}),
  };
  writeFileSync(resolve(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { task: { type: 'string' }, candidate: { type: 'string' }, out: { type: 'string' }, engines: { type: 'string' }, quick: { type: 'boolean' }, feel: { type: 'boolean' } } });
  const task = (await import(pathToFileURL(resolve(values.task)).href)).default;
  let html;
  try { html = readFileSync(values.candidate); } catch (e) { html = Buffer.from(''); }
  try {
    // --quick: builder self-tests only (chromium, short waits, short robustness); never used for scoring.
    const r = await evaluate({ task, html, out: values.out, ...(values.engines ? { engines: values.engines.split(',') } : {}), ...(values.quick ? { engines: ['chromium'], robustSteps: 40, actionTimeoutMs: 2500 } : {}), feel: !!values.feel });
    console.log(`${r.task}: ${r.passed}/${r.total}${r.qualified ? ' QUALIFIED' : ''} (${r.seconds.toFixed(1)} s)`);
    for (const x of r.results.filter((x) => !x.ok)) console.log(`FAIL ${x.engine} ${x.description} | ${x.detail.split('\n')[0]}`);
    if (r.feel) console.log(`FEEL S=${r.feel.sound?.S} G=${r.feel.gameplay?.G} (${r.feel.seconds.toFixed(1)} s)`);
  } catch (e) {
    // A candidate that is not even an HTML document gets a report with zero passes.
    mkdirSync(values.out, { recursive: true });
    writeFileSync(resolve(values.out, 'report.json'), JSON.stringify({ harness: HARNESS_VERSION, task: task.id, family: task.family, difficulty: task.difficulty, candidateSha256: sha256(html), passed: 0, total: 1, qualified: false, results: [{ engine: 'none', description: 'document shape', ok: false, detail: String(e.message) }] }, null, 2) + '\n');
    console.log(`${task.id}: 0/1 (${e.message})`);
  }
}
