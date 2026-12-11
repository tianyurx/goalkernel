// Push-blocks family. Rules from brief.txt.
const S = (level, player, crates, moves, status = 'playing') => ({ level, player, crates, moves, status });
const B = { U: '#up', D: '#down', L: '#left', R: '#right' };
const m = (s) => [...s].map((c) => B[c]);
const L1 = S(1, [1, 1], [[2, 2]], 0);
const L2 = S(2, [1, 1], [[2, 2], [2, 3]], 0);
const save = (level, history) => JSON.stringify({ level, history });
export default {
  id: 'lantern-haul', title: 'Lantern Haul', family: 'push-blocks', mechanism: 'sokoban-grid', difficulty: 3,
  storageKey: 'lantern-haul-v1',
  initial: L1,
  solution: [m('RD'), m('RDURRDDLU'), m('DRRRULDLULUURRDDRDL')],
  cases: [
    ['walls, crate-into-wall and crate-into-crate pushes are ignored', async (h) => {
      await h.play(m('RD'));
      await h.next();
      h.assert.deepEqual(await h.state(), L2);
      await h.play(m('L'));
      h.assert.deepEqual(await h.state(), L2, 'wall on the left');
      await h.play(m('U'));
      h.assert.deepEqual(await h.state(), L2, 'wall above');
      await h.play(m('D'));
      h.assert.deepEqual(await h.state(), S(2, [2, 1], [[2, 2], [2, 3]], 1));
      await h.play(m('R'));
      h.assert.deepEqual(await h.state(), S(2, [2, 1], [[2, 2], [2, 3]], 1), 'crate behind crate');
      await h.tap('#retry');
      await h.play(m('RD'));
      h.assert.deepEqual(await h.state(), S(2, [2, 2], [[2, 3], [3, 2]], 2));
      await h.play(m('D'));
      h.assert.deepEqual(await h.state(), S(2, [2, 2], [[2, 3], [3, 2]], 2), 'crate into wall');
      await h.play(m('R'));
      h.assert.deepEqual(await h.state(), S(2, [2, 3], [[2, 4], [3, 2]], 3), 'a legal push still works');
    }],
    ['undo steps back one legal move at a time; retry clears everything', async (h) => {
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), L1, 'undo with no history does nothing');
      await h.play(m('RRD'));
      h.assert.deepEqual(await h.state(), S(1, [2, 3], [[2, 2]], 3));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(1, [1, 3], [[2, 2]], 2));
      await h.play(m('UL'));
      h.assert.deepEqual(await h.state(), S(1, [1, 2], [[2, 2]], 3), 'the blocked U is not counted');
      await h.tap('#undo');
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(1, [1, 2], [[2, 2]], 1));
      await h.play(m('D'));
      h.assert.deepEqual(await h.state(), S(1, [2, 2], [[3, 2]], 2, 'won'));
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), S(1, [2, 2], [[3, 2]], 2, 'won'), 'no undo after a win');
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), L1);
      await h.nextBlocked();
    }],
    ['a won level ignores further moves; undo of a push restores the crate', async (h) => {
      await h.play(m('RD'));
      for (const a of m('UDLR')) await h.tapForce(a);
      h.assert.deepEqual(await h.state(), S(1, [2, 2], [[3, 2]], 2, 'won'));
      await h.next();
      await h.play(m('RD'));
      h.assert.deepEqual(await h.state(), S(2, [2, 2], [[2, 3], [3, 2]], 2));
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(2, [1, 2], [[2, 2], [2, 3]], 1), 'crate and porter both restored');
    }],
    ['save holds the exact history; partial progress and a later level reload', async (h) => {
      await h.play(m('RRL'));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: ['R', 'R', 'L'] });
      await h.reload();
      h.assert.deepEqual(await h.state(), S(1, [1, 2], [[2, 2]], 3));
      await h.tap('#undo');
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: ['R', 'R'] });
      await h.tap('#retry');
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: [] });
      await h.play(m('RD'));
      await h.next();
      await h.play(m('RD'));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: ['R', 'D'] });
      await h.reload();
      h.assert.deepEqual(await h.state(), S(2, [2, 2], [[2, 3], [3, 2]], 2));
    }],
    ['accepts a valid partial save from a later level', async (h) => {
      h.assert.deepEqual(await h.state(), S(2, [2, 2], [[2, 3], [3, 2]], 2));
      await h.play(m('RUR'));
      h.assert.deepEqual(await h.state(), S(2, [1, 4], [[2, 4], [3, 2]], 5));
    }, { save: save(2, ['R', 'D']) }],
    ['rejects a save whose history walks into a wall', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(1, ['R', 'U']) }],
    ['rejects a save whose history pushes a crate into a crate', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(2, ['D', 'R']) }],
    ['rejects a save with a move after the level was already won', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(1, ['R', 'D', 'L']) }],
    ['rejects a save with an unknown move', async (h) => { h.assert.deepEqual(await h.state(), L1); }, { save: save(1, ['R', 'X']) }],
  ],
};
