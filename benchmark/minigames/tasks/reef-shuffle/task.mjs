// Reef Shuffle: swap-match with finite per-column supplies. Expected snapshots were computed by an independent engine.
const B = (s) => s.split('');
const S = (level, board, movesLeft, cleared, goal, selected = null, status = 'playing') => ({ level, board: B(board), movesLeft, cleared, goal, selected, status });
const c = (i) => `[data-cell="${i}"]`;
const P = (...ids) => ids.map(c);
const L1 = 'BAACCCABBABABCCA', L2 = 'BBDBBDAACDCDCBAAABDACCDCD', L3 = 'CBBAADCACBDACBBCBDBAABCCA';
const toL2 = [...P(0, 4), '#next'];
const toL3 = [...toL2, ...P(18, 23, 1, 6), '#next'];
const undoBlocked = async (h) => {
  const b = h.page.locator('#undo');
  h.assert.ok(!await b.isVisible() || await b.isDisabled() || await b.getAttribute('aria-disabled') === 'true', '#undo unavailable');
};
export default {
  id: 'reef-shuffle', title: 'Reef Shuffle', family: 'swap-match', mechanism: 'M03-swap-cascade', difficulty: 4,
  storageKey: 'reef-shuffle-v1',
  initial: S(1, L1, 3, 0, 3),
  solution: [P(0, 4), P(18, 23, 1, 6), P(2, 7, 7, 8, 3, 4)],
  cases: [
    ['selection toggling and swaps without a run change nothing', async (h) => {
      await h.tap(c(0));
      h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3, 0));
      h.assert.equal(await h.page.locator(c(0)).getAttribute('aria-pressed'), 'true');
      await h.tap(c(0));
      h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3, null));
      await h.play([c(0), c(15)]);
      h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3, 15));
      await h.tap(c(14)); // adjacent but no run: swap rejected, no move spent
      h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3, null));
      await h.play([c(0), c(1)]);
      h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3, null));
      await h.play([c(0), c(5)]); // diagonal is not adjacent: selection moves
      h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3, 5));
    }],
    ['exact swap with a cascade; win ignores input; undo unavailable after a win', async (h) => {
      await h.play(P(0, 4));
      h.assert.deepEqual(await h.state(), S(1, 'BBCCBAABACAAAABA', 2, 6, 3, null, 'won'));
      await h.tap(c(5));
      h.assert.deepEqual(await h.state(), S(1, 'BBCCBAABACAAAABA', 2, 6, 3, null, 'won'));
      await undoBlocked(h);
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), S(1, 'BBCCBAABACAAAABA', 2, 6, 3, null, 'won'));
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3));
    }],
    ['supply order, undo and partial-progress save round trip', async (h) => {
      await h.play(toL2);
      h.assert.deepEqual(await h.state(), S(2, L2, 3, 0, 13));
      await h.play(P(18, 23));
      const m1 = S(2, 'ADABCDADBBCDACDAACBACCBCA', 2, 7, 13);
      h.assert.deepEqual(await h.state(), m1);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [[18, 23]] });
      await h.tap(c(3)); // a selection is not saved
      await h.reload();
      h.assert.deepEqual(await h.state(), m1);
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, L2, 3, 0, 13));
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), S(2, L2, 3, 0, 13));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [] });
      await h.play(P(18, 23, 1, 6));
      h.assert.deepEqual(await h.state(), S(2, 'ACDBCCDABBCDACDAACBACCBCA', 1, 13, 13, null, 'won'));
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, 'ACDBCCDABBCDACDAACBACCBCA', 1, 13, 13, null, 'won'));
    }],
    ['loss on the last move, stones, undo from loss, win on the last move', async (h) => {
      await h.play(toL3);
      h.assert.deepEqual(await h.state(), S(3, L3, 3, 0, 19));
      await h.play(P(2, 7, 7, 8, 1, 6));
      const lost = S(3, 'CBB#CDBDBBDACCBCBDDAABCCA', 0, 12, 19, null, 'lost');
      h.assert.deepEqual(await h.state(), lost);
      await h.play([c(0), c(1)]);
      h.assert.deepEqual(await h.state(), lost);
      await h.reload();
      h.assert.deepEqual(await h.state(), lost);
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(3, 'CADBCDBAABDACCBCBDDAABCCA', 1, 9, 19));
      await h.play(P(3, 4));
      h.assert.deepEqual(await h.state(), S(3, 'CAC##DBC##DAB##CBDC#ABCC#', 0, 24, 19, null, 'won'));
    }],
    ['retry then win level 3 exactly on the last move; no next after the final clear', async (h) => {
      await h.play(toL3);
      await h.play(P(2, 7, 7, 8, 1, 6));
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), S(3, L3, 3, 0, 19));
      await h.play(P(2, 7));
      h.assert.deepEqual(await h.state(), S(3, 'CBADCDCBCBDACBBCBDBAABCCA', 2, 3, 19));
      await h.play(P(7, 8, 3, 4));
      h.assert.deepEqual(await h.state(), S(3, 'CAC##DBC##DAB##CBDC#ABCC#', 0, 24, 19, null, 'won'));
      await h.nextBlocked();
      await h.reload();
      h.assert.deepEqual(await h.state(), S(3, 'CAC##DBC##DAB##CBDC#ABCC#', 0, 24, 19, null, 'won'));
    }],
    ['valid saved partial progress is restored', async (h) => {
      h.assert.deepEqual(await h.state(), S(2, 'ADABCDADBBCDACDAACBACCBCA', 2, 7, 13));
    }, { save: JSON.stringify({ level: 2, history: [[18, 23]] }) }],
    ['rejects a saved swap that creates no run', async (h) => { h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3)); }, { save: JSON.stringify({ level: 1, history: [[14, 15]] }) }],
    ['rejects a saved swap after the level was already won', async (h) => { h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3)); }, { save: JSON.stringify({ level: 1, history: [[0, 4], [4, 5]] }) }],
    ['rejects a saved swap with an index outside the board', async (h) => { h.assert.deepEqual(await h.state(), S(1, L1, 3, 0, 3)); }, { save: JSON.stringify({ level: 2, history: [[18, 23], [1, 99]] }) }],
  ],
};
