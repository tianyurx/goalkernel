// Lantern Workshop: turn-based resource management. Expected states computed by hand-checked independent model.
const S = (level, turnsLeft, oil, wood, lamps, target, status = 'playing') => ({ level, turnsLeft, oil, wood, lamps, target, status });
const a = (...names) => names.map((n) => `[data-action="${n}"]`);
const L1 = a('build');
const L2 = a('chop', 'press', 'chop', 'press', 'build', 'build');
const L3 = a('chop', 'press', 'chop', 'press', 'build', 'build', 'build');
const toL2 = [...L1, '#next'];
const toL3 = [...toL2, ...L2, '#next'];
const undoBlocked = async (h) => {
  const b = h.page.locator('#undo');
  h.assert.ok(!await b.isVisible() || await b.isDisabled() || await b.getAttribute('aria-disabled') === 'true', '#undo unavailable');
};
const start1 = S(1, 3, 5, 3, 0, 1), start2 = S(2, 6, 4, 0, 0, 2), start3 = S(3, 7, 4, 2, 0, 3);
export default {
  id: 'lantern-workshop', title: 'Lantern Workshop', family: 'turn-management', mechanism: 'R01-resource-sim', difficulty: 3,
  storageKey: 'lantern-workshop-v1',
  initial: start1,
  solution: [L1, L2, L3],
  cases: [
    ['actions lacking wood are ignored and marked disabled; legal actions apply with upkeep', async (h) => {
      await h.play(toL2);
      h.assert.deepEqual(await h.state(), start2);
      h.assert.equal(await h.page.locator('[data-action="press"]').getAttribute('aria-disabled'), 'true');
      h.assert.equal(await h.page.locator('[data-action="chop"]').getAttribute('aria-disabled'), 'false');
      await h.tapForce('[data-action="press"]');
      await h.tapForce('[data-action="build"]');
      h.assert.deepEqual(await h.state(), start2);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [] });
      await h.tap('[data-action="chop"]');
      h.assert.deepEqual(await h.state(), S(2, 5, 2, 3, 0, 2));
      await h.tap('[data-action="scavenge"]');
      h.assert.deepEqual(await h.state(), S(2, 4, 2, 4, 0, 2));
    }],
    ['an action that would leave oil below 1 is ignored; build at oil 1 is illegal', async (h) => {
      await h.play([...toL3, ...a('chop', 'press', 'chop', 'build')]);
      h.assert.deepEqual(await h.state(), S(3, 3, 1, 5, 1, 3));
      h.assert.equal(await h.page.locator('[data-action="build"]').getAttribute('aria-disabled'), 'true');
      h.assert.equal(await h.page.locator('[data-action="chop"]').getAttribute('aria-disabled'), 'true');
      await h.tapForce('[data-action="build"]');
      await h.tapForce('[data-action="chop"]');
      h.assert.deepEqual(await h.state(), S(3, 3, 1, 5, 1, 3));
      await h.tap('[data-action="press"]');
      h.assert.deepEqual(await h.state(), S(3, 2, 4, 4, 1, 3));
    }],
    ['oil running out loses; terminal input ignored; undo from the loss; retry', async (h) => {
      await h.play([...toL2, ...a('chop', 'chop')]);
      const lost = S(2, 4, 0, 6, 0, 2, 'lost');
      h.assert.deepEqual(await h.state(), lost);
      h.assert.match(await h.page.locator('#status').innerText(), /oil/i);
      await h.tapForce('[data-action="press"]');
      h.assert.deepEqual(await h.state(), lost);
      await h.reload();
      h.assert.deepEqual(await h.state(), lost);
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, 5, 2, 3, 0, 2));
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), start2);
    }],
    ['running out of turns loses; winning on the last turn with oil 0 still wins', async (h) => {
      await h.play([...toL3, ...a('scavenge', 'scavenge', 'scavenge', 'scavenge', 'scavenge', 'scavenge', 'scavenge')]);
      const lost = S(3, 0, 4, 9, 0, 3, 'lost');
      h.assert.deepEqual(await h.state(), lost);
      await h.tap('#retry');
      await h.play(L3);
      const won = S(3, 0, 0, 0, 3, 3, 'won');
      h.assert.deepEqual(await h.state(), won);
      await undoBlocked(h);
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), won);
      await h.nextBlocked();
      await h.reload();
      h.assert.deepEqual(await h.state(), won);
    }],
    ['partial progress save round trip and undo history', async (h) => {
      await h.play([...toL2, ...a('chop', 'press', 'chop')]);
      h.assert.deepEqual(await h.state(), S(2, 3, 3, 5, 0, 2));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: ['chop', 'press', 'chop'] });
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, 3, 3, 5, 0, 2));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, 4, 5, 2, 0, 2));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: ['chop', 'press'] });
    }],
    ['valid saved progress is restored', async (h) => {
      h.assert.deepEqual(await h.state(), S(3, 5, 5, 4, 0, 3));
    }, { save: JSON.stringify({ level: 3, history: ['chop', 'press'] }) }],
    ['rejects a saved action lacking wood', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 2, history: ['press'] }) }],
    ['rejects a saved action that would leave oil below 1', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 3, history: ['chop', 'press', 'chop', 'build', 'chop'] }) }],
    ['rejects a saved action after the level was won', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: ['build', 'scavenge'] }) }],
    ['rejects an unknown saved action name', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: ['craft'] }) }],
  ],
};
