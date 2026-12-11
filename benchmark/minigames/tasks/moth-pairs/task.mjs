// Memory-pairs family. Rules from brief.txt.
const D = 'down', U = 'up', M = 'matched';
const S = (level, faces, tries, status = 'playing') => ({ level, faces, tries, status });
const c = (i) => `button[data-card="${i}"]`;
const seq = (...a) => a.map(c);
const L1 = S(1, [D, D, D, D], 0);
const save = (level, history) => JSON.stringify({ level, history });
export default {
  id: 'moth-pairs', title: 'Moth Pairs', family: 'memory-pairs', mechanism: 'flip-match', difficulty: 1,
  storageKey: 'moth-pairs-v1',
  initial: L1,
  solution: [seq(0, 3, 1, 2), seq(3, 4, 1, 5, 0, 6, 2, 7), seq(0, 8, 1, 11, 2, 6, 3, 9, 4, 10, 5, 7)],
  cases: [
    ['a failed pair stays up until the next tap, then flips back', async (h) => {
      await h.play(seq(0, 1));
      h.assert.deepEqual(await h.state(), S(1, [U, U, D, D], 1));
      await h.tapForce(c(0));
      await h.tapForce(c(1));
      h.assert.deepEqual(await h.state(), S(1, [U, U, D, D], 1), 'tapping up cards changes nothing');
      await h.play(seq(2));
      h.assert.deepEqual(await h.state(), S(1, [D, D, U, D], 1));
      await h.play(seq(1));
      h.assert.deepEqual(await h.state(), S(1, [D, M, M, D], 2));
      await h.tapForce(c(1));
      await h.tapForce(c(2));
      h.assert.deepEqual(await h.state(), S(1, [D, M, M, D], 2), 'matched cards are ignored');
      await h.play(seq(0, 3));
      h.assert.deepEqual(await h.state(), S(1, [M, M, M, M], 3, 'won'));
    }],
    ['a single open card is not an attempt; a perfect run counts every pair once', async (h) => {
      await h.play(seq(0));
      h.assert.deepEqual(await h.state(), S(1, [U, D, D, D], 0));
      await h.tapForce(c(0));
      h.assert.deepEqual(await h.state(), S(1, [U, D, D, D], 0));
      await h.play(seq(3));
      h.assert.deepEqual(await h.state(), S(1, [M, D, D, M], 1));
      await h.play(seq(1, 2));
      h.assert.deepEqual(await h.state(), S(1, [M, M, M, M], 2, 'won'));
      await h.next();
      await h.play(seq(0, 1, 6));
      h.assert.deepEqual(await h.state(), S(2, [D, D, D, D, D, D, U, D], 1));
      await h.play(seq(0));
      h.assert.deepEqual(await h.state(), S(2, [M, D, D, D, D, D, M, D], 2));
    }],
    ['undo restores a failed pair that the undone tap had flipped back; retry clears', async (h) => {
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), L1, 'nothing to undo');
      await h.play(seq(0, 1, 2));
      h.assert.deepEqual(await h.state(), S(1, [D, D, U, D], 1));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(1, [U, U, D, D], 1));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(1, [U, D, D, D], 0));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), L1);
      await h.play(seq(0, 1, 2));
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), L1);
      await h.play(seq(0, 3, 1, 2));
      h.assert.deepEqual(await h.state(), S(1, [M, M, M, M], 2, 'won'));
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), S(1, [M, M, M, M], 2, 'won'), 'no undo after a win');
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), L1);
    }],
    ['save keeps only accepted taps and restores a failed pair after reload', async (h) => {
      await h.play(seq(0, 1));
      await h.tapForce(c(0));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: [0, 1] });
      await h.reload();
      h.assert.deepEqual(await h.state(), S(1, [U, U, D, D], 1));
      await h.play(seq(3));
      h.assert.deepEqual(await h.state(), S(1, [D, D, D, U], 1));
      await h.tap('#undo');
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: [0, 1] });
      await h.play(seq(2, 1));
      await h.reload();
      h.assert.deepEqual(await h.state(), S(1, [D, M, M, D], 2));
    }],
    ['accepts a valid partial save from level 2', async (h) => {
      h.assert.deepEqual(await h.state(), S(2, [D, M, D, D, D, M, D, D], 2));
      await h.play(seq(3));
      h.assert.deepEqual(await h.state(), S(2, [D, M, D, U, D, M, D, D], 2));
    }, { save: save(2, [0, 1, 5, 1]) }],
    ['rejects a save that taps an up card again', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [0, 0]) }],
    ['rejects a save with a tap after the level was won', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [3, 4, 1, 5, 0, 6, 2, 7, 0]) }],
    ['rejects a save with an out-of-range card', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [0, 8]) }],
    ['rejects a save with string indexes', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, ['0', '6']) }],
  ],
};
