// Builder-facing self-check: ONLY what tasks/COMMON.txt states, no task rules,
// no reference solutions. Any production system may call it (tool game.check).
export default {
  id: 'selfcheck', title: 'COMMON contract self-check', family: 'selfcheck', difficulty: 0,
  storageKey: '__unknown__', skipCommon: true, initial: null, solution: [],
  cases: [
    ['loads at level 1, playing, with #status, #level and an unavailable #next', async (h) => {
      const s = await h.state();
      h.assert.ok(s && typeof s === 'object', 'window.benchState() returns an object');
      h.assert.equal(s.level, 1, 'snapshot.level is 1 at a fresh start');
      h.assert.equal(s.status, 'playing', 'snapshot.status is "playing" at a fresh start');
      h.assert.match(await h.page.locator('#level').innerText(), /1/, '#level shows 1');
      await h.nextBlocked();
    }],
    ['portrait layout: no horizontal overflow, visible buttons at least 44x44, #status has text', async (h) => { await h.layout(); }],
    ['benchState returns a fresh copy', async (h) => {
      const before = await h.state();
      await h.page.evaluate(() => { const s = window.benchState(); for (const k of Object.keys(s)) s[k] = null; });
      h.assert.deepEqual(await h.state(), before);
    }],
    ['still loads and reports a snapshot when localStorage throws', async (h) => {
      const s = await h.state();
      h.assert.equal(s.level, 1);
    }, { denyStorage: true }],
  ],
};
