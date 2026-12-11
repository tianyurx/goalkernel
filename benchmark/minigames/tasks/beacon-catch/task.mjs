// Beacon Catch: fixed-step real-time timing game. Determinism comes from window.benchAdvance(ms) and the #step control.
const S = (level, tick, marker, zone, hits, goal, attemptsLeft, running, status) => ({ level, tick, marker, zone, hits, goal, attemptsLeft, running, status });
const adv = (h, ms) => h.page.evaluate((m) => window.benchAdvance(m), ms);
const rep = (n, x) => Array(n).fill(x);
const hit = '#hit', step = '#step';
const L1 = [...rep(2, step), hit, ...rep(3, step), hit];
const L2 = [...rep(6, step), hit, ...rep(8, step), hit, ...rep(6, step), hit];
const L3 = [step, hit, ...rep(2, step), hit, ...rep(3, step), hit];
const start1 = S(1, 0, 0, [10, 20], 0, 2, 4, false, 'playing');
const start2 = S(2, 0, 0, [30, 34], 0, 3, 5, false, 'playing');
const start3 = S(3, 0, 0, [10, 13], 0, 3, 4, false, 'playing');
const toL2 = [...L1, '#next'];
const toL3 = [...toL2, ...L2, '#next'];
export default {
  id: 'beacon-catch', title: 'Beacon Catch', family: 'timing-action', mechanism: 'A01-timing-zone', difficulty: 4,
  storageKey: 'beacon-catch-v1',
  initial: start1,
  solution: [L1, L2, L3],
  cases: [
    ['the simulation advances in whole 20 ms steps with a carried remainder', async (h) => {
      await adv(h, 19);
      h.assert.deepEqual(await h.state(), start1);
      await adv(h, 1);
      h.assert.deepEqual(await h.state(), S(1, 1, 1, [10, 20], 0, 2, 4, false, 'playing'));
      await adv(h, 59);
      h.assert.deepEqual(await h.state(), S(1, 3, 3, [10, 20], 0, 2, 4, false, 'playing'));
      await adv(h, 1);
      h.assert.equal((await h.state()).tick, 4);
      await adv(h, 1000);
      h.assert.deepEqual(await h.state(), S(1, 54, 26, [10, 20], 0, 2, 4, false, 'playing')); // bounced back from 40
    }],
    ['hits, misses and attempts; a catch on the last attempt wins', async (h) => {
      await adv(h, 200);
      h.assert.deepEqual(await h.state(), S(1, 10, 10, [10, 20], 0, 2, 4, false, 'playing'));
      await h.tap(hit);
      h.assert.deepEqual(await h.state(), S(1, 10, 10, [25, 35], 1, 2, 3, false, 'playing'));
      await h.tap(hit);
      await h.tap(hit);
      h.assert.deepEqual(await h.state(), S(1, 10, 10, [25, 35], 1, 2, 1, false, 'playing'));
      await h.play(rep(3, step));
      h.assert.deepEqual(await h.state(), S(1, 25, 25, [25, 35], 1, 2, 1, false, 'playing'));
      await h.tap(hit);
      h.assert.deepEqual(await h.state(), S(1, 25, 25, null, 2, 2, 0, false, 'won'));
      h.assert.ok(await h.page.locator('#next').isVisible(), '#next is shown after the level 1 win');
    }],
    ['running out of attempts loses; every control is ignored afterwards; retry', async (h) => {
      await h.play(rep(4, hit));
      const lost = S(1, 0, 0, [10, 20], 0, 2, 0, false, 'lost');
      h.assert.deepEqual(await h.state(), lost);
      await h.tapForce(hit); await h.tapForce(step); await h.tapForce('#run');
      await adv(h, 500);
      h.assert.deepEqual(await h.state(), lost);
      await h.nextBlocked();
      await h.reload();
      h.assert.deepEqual(await h.state(), lost);
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), start1);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: [] });
    }],
    ['run and pause use animation frames; pausing freezes ticks and discards the remainder', async (h) => {
      await h.tap('#run');
      h.assert.equal((await h.state()).running, true);
      h.assert.equal(await h.page.locator('#run').getAttribute('aria-pressed'), 'true');
      h.assert.equal(await h.page.locator(step).getAttribute('aria-disabled'), 'true');
      const delta = await h.page.evaluate(() => { const t0 = window.benchState().tick; document.querySelector('#step').click(); return window.benchState().tick - t0; });
      h.assert.equal(delta, 0, '#step is ignored while running');
      await h.page.waitForTimeout(500);
      await h.tap('#run');
      const s1 = await h.state();
      h.assert.equal(s1.running, false);
      h.assert.ok(s1.tick >= 5, `ticks advanced while running: ${s1.tick}`);
      h.assert.equal(await h.page.locator('#run').getAttribute('aria-pressed'), 'false');
      await h.page.waitForTimeout(250);
      h.assert.deepEqual(await h.state(), s1);
      await adv(h, 19);
      h.assert.equal((await h.state()).tick, s1.tick);
      await adv(h, 1);
      h.assert.equal((await h.state()).tick, s1.tick + 1);
    }],
    ['level 2 bounce timing, hits recorded as ticks, reload restores a paused game', async (h) => {
      await h.play(toL2);
      h.assert.deepEqual(await h.state(), start2);
      await adv(h, 600);
      await h.tap(hit);
      h.assert.deepEqual(await h.state(), S(2, 30, 30, [6, 10], 1, 3, 4, false, 'playing'));
      await adv(h, 800);
      h.assert.deepEqual(await h.state(), S(2, 70, 10, [6, 10], 1, 3, 4, false, 'playing'));
      await h.tap(hit);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [30, 70] });
      await adv(h, 100);
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, 70, 10, [20, 23], 2, 3, 3, false, 'playing'));
      await adv(h, 600);
      await h.tap(hit);
      h.assert.deepEqual(await h.state(), S(2, 100, 20, null, 3, 3, 2, false, 'won'));
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, 100, 20, null, 3, 3, 2, false, 'won'));
    }],
    ['level 3 moves two positions per step', async (h) => {
      await h.play(toL3);
      h.assert.deepEqual(await h.state(), start3);
      await adv(h, 20);
      h.assert.deepEqual(await h.state(), S(3, 1, 2, [10, 13], 0, 3, 4, false, 'playing'));
      await h.tap(step);
      h.assert.deepEqual(await h.state(), S(3, 6, 12, [10, 13], 0, 3, 4, false, 'playing'));
      await h.tap(hit); // 12 is inside [10,13]
      h.assert.deepEqual(await h.state(), S(3, 6, 12, [30, 33], 1, 3, 3, false, 'playing'));
    }],
    ['valid saved hits are restored paused at the last hit tick', async (h) => {
      h.assert.deepEqual(await h.state(), S(2, 70, 10, [20, 23], 2, 3, 3, false, 'playing'));
    }, { save: JSON.stringify({ level: 2, history: [30, 70] }) }],
    ['a saved miss counts as an attempt', async (h) => {
      h.assert.deepEqual(await h.state(), S(1, 3, 3, [10, 20], 0, 2, 3, false, 'playing'));
    }, { save: JSON.stringify({ level: 1, history: [3] }) }],
    ['rejects saved ticks that decrease', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: [10, 5] }) }],
    ['rejects a non-integer saved tick', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: [10.5] }) }],
    ['rejects a saved hit after the level was lost', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: [0, 0, 0, 0, 10] }) }],
    ['rejects a saved hit after the level was won', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: [10, 25, 25] }) }],
  ],
};
