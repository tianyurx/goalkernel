import { test } from "node:test";
import assert from "node:assert/strict";
import { createGame, tap } from "./game.js";

test("tap toggles a cell and scores", () => {
  const g = tap(createGame(), 0);
  assert.equal(g.cells[0], 1);
  assert.equal(g.score, 1);
});
