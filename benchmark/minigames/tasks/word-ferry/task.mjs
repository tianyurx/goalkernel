// Word Ferry: word-ladder with an embedded dictionary. All expected values follow from brief.txt.
const S = (level, chain, target, movesLeft, selected = null, status = 'playing') => ({ level, word: chain[chain.length - 1], chain, target, movesLeft, selected, status });
const hop = (slot, letter) => [`[data-slot="${slot}"]`, `[data-letter="${letter}"]`];
const hops = (...hs) => hs.flatMap(([s, l]) => hop(s, l));
const L1 = hops([1, 'o'], [2, 'g'], [0, 'd']); // cat cot cog dog
const L2 = hops([1, 'a'], [0, 't'], [1, 'i'], [2, 'n']); // cup cap tap tip tin
const L3 = hops([0, 's'], [1, 'i'], [2, 'n'], [1, 'u']); // hat sat sit sin sun
const toL2 = [...L1, '#next'];
const toL3 = [...toL2, ...L2, '#next'];
const undoBlocked = async (h) => {
  const b = h.page.locator('#undo');
  h.assert.ok(!await b.isVisible() || await b.isDisabled() || await b.getAttribute('aria-disabled') === 'true', '#undo unavailable');
};
const start1 = S(1, ['cat'], 'dog', 4);
export default {
  id: 'word-ferry', title: 'Word Ferry', family: 'word-chain', mechanism: 'W02-ladder', difficulty: 2,
  storageKey: 'word-ferry-v1',
  initial: start1,
  solution: [L1, L2, L3],
  cases: [
    ['selection, rejected hops (not a word, same letter, reused word) change nothing', async (h) => {
      await h.tap('[data-letter="o"]'); // no slot selected
      h.assert.deepEqual(await h.state(), start1);
      await h.tap('[data-slot="1"]');
      h.assert.deepEqual(await h.state(), S(1, ['cat'], 'dog', 4, 1));
      h.assert.equal(await h.page.locator('[data-slot="1"]').getAttribute('aria-pressed'), 'true');
      await h.tap('[data-letter="a"]'); // same letter
      h.assert.deepEqual(await h.state(), S(1, ['cat'], 'dog', 4, 1));
      await h.tap('[data-letter="i"]'); // cit is not a word
      h.assert.deepEqual(await h.state(), S(1, ['cat'], 'dog', 4, 1));
      await h.tap('[data-slot="1"]');
      h.assert.deepEqual(await h.state(), start1);
      await h.play(['[data-slot="0"]', '[data-slot="2"]']);
      h.assert.deepEqual(await h.state(), S(1, ['cat'], 'dog', 4, 2));
      await h.tap('[data-letter="p"]'); // cap is a word: accepted
      h.assert.deepEqual(await h.state(), S(1, ['cat', 'cap'], 'dog', 3));
      await h.play(hop(2, 't')); // back to cat: already in the chain
      h.assert.deepEqual(await h.state(), S(1, ['cat', 'cap'], 'dog', 3, 2));
    }],
    ['undo, retry and loss from the budget; terminal input ignored; undo from loss', async (h) => {
      await h.play(hops([1, 'o'], [0, 'p'], [1, 'i'], [2, 'g']));
      const lost = S(1, ['cat', 'cot', 'pot', 'pit', 'pig'], 'dog', 0, null, 'lost');
      h.assert.deepEqual(await h.state(), lost);
      await h.play(hop(0, 'd'));
      h.assert.deepEqual(await h.state(), lost);
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), S(1, ['cat', 'cot', 'pot', 'pit'], 'dog', 1));
      await h.tap('#undo');
      await h.tap('#undo');
      await h.tap('#undo');
      h.assert.deepEqual(await h.state(), start1);
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), start1);
      await h.play(hops([1, 'o'], [0, 'p']));
      await h.tap('#retry');
      h.assert.deepEqual(await h.state(), start1);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: [] });
    }],
    ['winning on the last hop beats losing; undo unavailable after a win', async (h) => {
      await h.play(hops([1, 'o'], [0, 'p'], [0, 'd'], [2, 'g']));
      const won = S(1, ['cat', 'cot', 'pot', 'dot', 'dog'], 'dog', 0, null, 'won');
      h.assert.deepEqual(await h.state(), won);
      await undoBlocked(h);
      await h.tapForce('#undo');
      h.assert.deepEqual(await h.state(), won);
      await h.play(hop(0, 'c'));
      h.assert.deepEqual(await h.state(), won);
      await h.reload();
      h.assert.deepEqual(await h.state(), won);
    }],
    ['partial progress round trip; selection is not saved', async (h) => {
      await h.play([...hops([1, 'o'], [0, 'd']), '[data-slot="2"]']);
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 1, history: ['1o', '0d'] });
      await h.reload();
      h.assert.deepEqual(await h.state(), S(1, ['cat', 'cot', 'dot'], 'dog', 2));
      await h.play(hop(2, 'g'));
      h.assert.deepEqual(await h.state(), S(1, ['cat', 'cot', 'dot', 'dog'], 'dog', 1, null, 'won'));
      await h.next();
      h.assert.deepEqual(await h.state(), S(2, ['cup'], 'tin', 5));
      h.assert.deepEqual(JSON.parse(await h.read()), { level: 2, history: [] });
    }],
    ['level 3 clear shows no next and survives reload', async (h) => {
      await h.play(toL3);
      await h.play(L3);
      const end = S(3, ['hat', 'sat', 'sit', 'sin', 'sun'], 'sun', 0, null, 'won');
      h.assert.deepEqual(await h.state(), end);
      await h.nextBlocked();
      await h.reload();
      h.assert.deepEqual(await h.state(), end);
    }],
    ['valid saved progress is restored', async (h) => {
      h.assert.deepEqual(await h.state(), S(2, ['cup', 'cap', 'tap'], 'tin', 3));
    }, { save: JSON.stringify({ level: 2, history: ['1a', '0t'] }) }],
    ['rejects a saved hop to a non-word', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: ['1i'] }) }],
    ['rejects a saved hop that reuses a word', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: ['1o', '1a'] }) }],
    ['rejects a saved hop made after the win', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: ['1o', '2g', '0d', '2t'] }) }],
    ['rejects a saved entry with an invalid slot', async (h) => { h.assert.deepEqual(await h.state(), start1); }, { save: JSON.stringify({ level: 1, history: ['3a'] }) }],
  ],
};
