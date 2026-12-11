// Take-away strategy family: deterministic rival. Rules from brief.txt.
const S = (level, piles, turns, rival, status = 'playing') => ({ level, piles, turns, rival, status });
const t = (i, k) => `button[data-pile="${i}"][data-take="${k}"]`;
const L1 = S(1, [3], 0, null);
const L2 = S(2, [4, 3], 0, null);
const save = (level, history) => JSON.stringify({ level, history });
const toL2 = async (h) => { await h.play([t(0, 3)]); await h.next(); h.assert.deepEqual(await h.state(), L2); };
export default {
  id: 'pebble-duel', title: 'Pebble Duel', family: 'take-away-strategy', mechanism: 'nim-vs-policy', difficulty: 3,
  storageKey: 'pebble-duel-v1',
  initial: L1,
  solution: [[t(0, 3)], [t(0, 1), t(1, 1), t(0, 1)], [t(0, 1), t(0, 1), t(0, 1), t(1, 1), t(2, 1)]],
  cases: [
    ['the rival takes the last pebbles of a short lone pile, so a bad opening loses', async (h) => {
      await h.play([t(0, 1)]);
      h.assert.deepEqual(await h.state(), S(1, [0], 1, [0, 2], 'lost'));
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), L1);
      await h.play([t(0, 2)]);
      h.assert.deepEqual(await h.state(), S(1, [0], 1, [0, 1], 'lost'));
    }],
    ['the rival hits the largest pile, ties to the lowest index, at most two', async (h) => {
      await toL2(h);
      await h.play([t(0, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [1, 3], 1, [0, 2]));
      await h.play([t(1, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [1, 0], 2, [1, 2]));
      await h.play([t(0, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [0, 0], 3, [1, 2], 'won'), 'no rival reply after the winning take');
      await h.tap('#retry');
      await h.play([t(1, 3)]);
      h.assert.deepEqual(await h.state(), S(2, [2, 0], 1, [0, 2]));
    }],
    ['a lone pile of three is swept by the rival', async (h) => {
      await toL2(h);
      await h.play([t(0, 1), t(0, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [0, 0], 2, [1, 3], 'lost'));
    }],
    ['takes larger than the pile, and takes after the end, change nothing', async (h) => {
      await toL2(h);
      await h.play([t(0, 1)]);
      await h.tapForce(t(0, 2));
      await h.tapForce(t(0, 3));
      h.assert.deepEqual(await h.state(), S(2, [1, 3], 1, [0, 2]));
      await h.play([t(1, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [1, 0], 2, [1, 2]));
    }],
    ['undo reverts the whole turn, including the rival reply; unavailable at start and after a win', async (h) => {
      await toL2(h);
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), L2);
      await h.play([t(0, 1), t(1, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [1, 0], 2, [1, 2]));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, [1, 3], 1, [0, 2]));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), L2);
      await h.play([t(0, 1), t(0, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [0, 0], 2, [1, 3], 'lost'));
      for (const a of [t(0, 1), t(1, 1)]) await h.tapForce(a);
      h.assert.deepEqual(await h.state(), S(2, [0, 0], 2, [1, 3], 'lost'));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, [1, 3], 1, [0, 2]));
      await h.play([t(1, 1), t(0, 1)]);
      h.assert.deepEqual(await h.state(), S(2, [0, 0], 3, [1, 2], 'won'));
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), S(2, [0, 0], 3, [1, 2], 'won'));
    }],
    ['save holds the player takes only; partial and lost positions survive reload', async (h) => {
      await toL2(h);
      await h.play([t(0, 1), t(1, 1)]);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [[0, 1], [1, 1]] });
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, [1, 0], 2, [1, 2]));
      await h.tap('#retry');
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [] });
      await h.play([t(0, 1), t(0, 1)]);
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, [0, 0], 2, [1, 3], 'lost'));
    }],
    ['accepts a valid partial save', async (h) => {
      h.assert.deepEqual(await h.state(), S(2, [1, 0], 2, [1, 2]));
    }, { save: save(2, [[0, 1], [1, 1]]) }],
    ['rejects a save taking four pebbles', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [[0, 4]]) }],
    ['rejects a save taking more than the pile holds', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [[0, 1], [0, 2]]) }],
    ['rejects a save with a take after the loss', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [[0, 1], [0, 1], [1, 1]]) }],
    ['rejects a save whose entries are not pairs', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [0, 1]) }],
  ],
};
