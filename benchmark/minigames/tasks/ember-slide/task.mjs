// Merge-grid family. Rules from brief.txt.
const S = (level, board, movesLeft, status = 'playing') => ({ level, board, movesLeft, status });
const B = { U: '#up', D: '#down', L: '#left', R: '#right' };
const m = (s) => [...s].map((c) => B[c]);
const save = (level, history) => JSON.stringify({ level, history });
const L1 = S(1, [[2, 2, 0], [0, 0, 0], [0, 0, 0]], 3);
const L2 = S(2, [[2, 0, 2], [0, 0, 0], [2, 0, 0]], 8);
const LOSS = 'LRLRDLUR';
const toL2 = async (h) => { await h.play(m('L')); await h.next(); h.assert.deepEqual(await h.state(), L2); };
export default {
  id: 'ember-slide', title: 'Ember Slide', family: 'merge-grid', mechanism: 'slide-merge', difficulty: 3,
  storageKey: 'ember-slide-v1',
  initial: L1,
  solution: [m('L'), m('LRURLUL'), m('LRLLRLRLRUULL')],
  cases: [
    ['an unchanged slide is ignored without spawn or cost; wins on a one-move line', async (h) => {
      await h.play(m('U'));
      h.assert.deepEqual(await h.state(), L1);
      await h.play(m('DL'));
      h.assert.deepEqual(await h.state(), S(1, [[2, 0, 0], [0, 0, 0], [4, 0, 0]], 1, 'won'));
      await h.next();
      await h.play(m('L'));
      h.assert.deepEqual(await h.state(), S(2, [[4, 2, 0], [0, 0, 0], [2, 0, 0]], 7));
      await h.play(m('L'));
      h.assert.deepEqual(await h.state(), S(2, [[4, 2, 0], [0, 0, 0], [2, 0, 0]], 7), 'second L does nothing');
      await h.play(m('R'));
      h.assert.deepEqual(await h.state(), S(2, [[2, 4, 2], [0, 0, 0], [0, 0, 2]], 6), 'spawn index did not advance on the ignored slide');
    }],
    ['each tile fuses once per slide and spawns follow the cycling sequence', async (h) => {
      await toL2(h);
      await h.play(m('U'));
      h.assert.deepEqual(await h.state(), S(2, [[4, 2, 2], [0, 0, 0], [0, 0, 0]], 7));
      await h.play(m('R'));
      h.assert.deepEqual(await h.state(), S(2, [[2, 4, 4], [0, 0, 0], [0, 0, 0]], 6), '2,2 fuse to 4 and stop; no chain to 8');
      await h.play(m('L'));
      h.assert.deepEqual(await h.state(), S(2, [[2, 8, 4], [0, 0, 0], [0, 0, 0]], 5), 'third spawn is 4 in the first empty cell');
    }],
    ['winning on the last move beats losing; the won board is frozen', async (h) => {
      await toL2(h);
      await h.play(m('LRLRDLUU'));
      h.assert.deepEqual(await h.state(), S(2, [[16, 4, 2], [0, 2, 0], [0, 0, 0]], 0, 'won'));
      for (const a of m('UDLR')) await h.tapForce(a);
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), S(2, [[16, 4, 2], [0, 2, 0], [0, 0, 0]], 0, 'won'));
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), L2);
    }],
    ['running out of moves loses; undo works from the loss; retry restarts the spawn sequence', async (h) => {
      await toL2(h);
      await h.play(m(LOSS));
      h.assert.deepEqual(await h.state(), S(2, [[8, 4, 2], [2, 8, 2], [0, 0, 0]], 0, 'lost'));
      for (const a of m('UDLR')) await h.tapForce(a);
      h.assert.deepEqual(await h.state(), S(2, [[8, 4, 2], [2, 8, 2], [0, 0, 0]], 0, 'lost'));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, [[8, 4, 2], [8, 2, 0], [0, 0, 0]], 1));
      await h.play(m('U'));
      h.assert.deepEqual(await h.state(), S(2, [[16, 4, 2], [0, 2, 0], [0, 0, 0]], 0, 'won'));
      await h.tap('#retry');
      await h.play(m('L'));
      h.assert.deepEqual(await h.state(), S(2, [[4, 2, 0], [0, 0, 0], [2, 0, 0]], 7));
    }],
    ['undo gives back the spawn position, and an empty history cannot be undone', async (h) => {
      await toL2(h);
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), L2);
      await h.play(m('LR'));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, [[4, 2, 0], [0, 0, 0], [2, 0, 0]], 7));
      await h.play(m('R'));
      h.assert.deepEqual(await h.state(), S(2, [[2, 4, 2], [0, 0, 0], [0, 0, 2]], 6), 'same spawn again after undo');
      await h.tap('#undo');
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), L2);
    }],
    ['save holds the exact history; partial and lost positions survive reload', async (h) => {
      await toL2(h);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [] });
      await h.play(m('UR'));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: ['U', 'R'] });
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, [[2, 4, 4], [0, 0, 0], [0, 0, 0]], 6));
      await h.tap('#retry');
      await h.play(m(LOSS));
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, [[8, 4, 2], [2, 8, 2], [0, 0, 0]], 0, 'lost'));
    }],
    ['accepts a valid partial save', async (h) => {
      h.assert.deepEqual(await h.state(), S(2, [[2, 4, 4], [0, 0, 0], [0, 0, 0]], 6));
    }, { save: save(2, ['U', 'R']) }],
    ['rejects a save containing an unchanged slide', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, ['L', 'L']) }],
    ['rejects a save with a slide after the budget ran out', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, [...LOSS, 'U']) }],
    ['rejects a save with a slide after the win', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(1, ['L', 'D']) }],
    ['rejects a save with an unknown direction', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, ['L', 'X']) }],
  ],
};
