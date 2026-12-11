# Authoring a mini-game benchmark task (harness v1)

A task asks a production system to build **one original small mobile web game** from a written brief. The game is then checked automatically in a sealed browser container. Study the two examples first:

- `tasks/lantern-haul/`
- `tasks/moth-pairs/`

## Files in a task directory

| File | Content |
|---|---|
| `brief.txt` | The game-specific brief. It must start with `Game title: <Name>.` The shared contract `tasks/COMMON.txt` is always given to the builder alongside it. |
| `task.mjs` | The verifier module (format below). |
| `reference.html` | Your own complete solution. It must pass every case. |
| `mutants/*.html` | At least 3 copies of the reference, each with one realistic defect (for example: a rule bug, a broken save, an off-by-one level, a missing control, a layout overflow, a snapshot that leaks internal state). Each must fail at least one case. |
| `calibration.json` | Written by `author-check.mjs`. Do not edit it. |

## Brief rules

**What the brief must contain**
- An **original** game: your own name, theme and level data. It must not be a recreation of an existing commercial game's name, characters, art or levels. Common mechanics (swap, merge, push, flip, connect…) are fine.
- 3 levels, from very easy (a tutorial) to harder.
- Every level fully specified as data in the brief: board, start state, goal. The builder must not have to invent anything that the verifier checks.
- The exact snapshot shape `window.benchState()` returns. It must include `level` (1-based) and `status` (`"playing"`, `"won"`, or also `"lost"` if the game can be lost).
- The exact control selectors the verifier uses. Examples: `button[data-cell="<i>"]` for board cells; `#undo`, `#reset` or `#retry`, and `#next` for actions.
- The localStorage key and save format, plus how a save is validated on load.

**What the brief must not contain**
- Hidden expectations. Anything a case asserts must follow unambiguously from `COMMON.txt` plus the brief.

**Real-time games**
- These may override COMMON's "no timer" rule only if the brief requires a fixed-step simulation that is advanced only by `requestAnimationFrame`, and exposes `window.benchAdvance(ms)` so that the tests are deterministic.
- Say so explicitly in the brief: "this brief overrides COMMON on timers as follows: …".

## `task.mjs` format

```js
export default {
  id: 'kebab-id', title: 'Title', family: 'mechanism-family', mechanism: 'short code', difficulty: 1..5,
  storageKey: 'kebab-id-v1',
  initial: { level: 1, status: 'playing', ... },   // exact fresh snapshot
  solution: [[...actions level 1], [...level 2], [...level 3]],  // reference winning lines
  cases: [ ['description', async (h) => { ... }, fixture?], ... ],  // >= 4 task-specific cases
};
```

**Actions**
- A CSS selector string to tap.
- `{force: selector}`: tap even when the control is disabled (to prove illegal input changes nothing).
- `{focus: selector, key: 'Enter'}`: keyboard input.

**Helpers `h`**
- `page`, `assert`
- `state()`, `tap(sel)`, `tapForce(sel)`, `act(a)`, `play(actions)`
- `next()`, `nextBlocked()`, `layout()`, `read()` (raw saved string), `reload()`, `shot(name)`

**Fixture**
- `{save: '<raw localStorage string>'}` seeds a save before the page loads.
- `{denyStorage: true}` makes storage throw.

**Every task gets these for free** (do not repeat them):
- fresh start equals `initial`
- layout: no horizontal overflow; visible buttons ≥ 44 px
- snapshot is a copy
- each level is winnable by `solution`
- `#next` gating and final level
- won level survives reload
- corrupt or wrong-typed save → level 1
- blocked storage still plays
- 120 seeded random taps produce no page errors

**Your task cases must test the rules:**
- illegal moves change nothing;
- undo/retry semantics;
- the losing condition, if any;
- partial progress and save round-trip;
- rejection of a plausible but invalid save;
- any guide or hint the brief requires.

Assert exact snapshots.

## Calibrating

```bash
node benchmark/minigames/author-check.mjs <taskDir>
```

This runs entirely inside the verified Linux browser container (no network, read-only, non-root). It needs about 2 minutes per task.

**The task is accepted only when the check prints `"ok": true`.** That requires all of:
- the reference qualifies on two runs with identical results;
- every mutant is caught;
- there are at least 4 task cases.

If the reference fails, fix the reference or the case. **Never weaken a case just to make a mutant pass or fail.**

**Do not open candidate HTML in a browser on the host.** Use only `author-check.mjs`.
