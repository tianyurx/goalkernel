import { test } from "node:test";
import assert from "node:assert/strict";
import { TRANSITIONS, canTransition } from "../../src/kernel/lifecycle.ts";
import type { Status } from "../../src/protocol/types.ts";

const ALL: Status[] = ["runnable", "running", "waiting", "cancelling", "succeeded", "failed", "cancelled"];

test("transition table matches DESIGN.md §10 exactly", () => {
  const expected = new Set([
    "runnable>running", "running>runnable", "running>waiting", "running>cancelling", "running>failed",
    "waiting>runnable", "waiting>cancelling", "runnable>cancelling",
    "cancelling>succeeded", "cancelling>failed", "cancelling>cancelled",
  ]);
  for (const from of ALL) for (const to of ALL) {
    assert.equal(canTransition(from, to), expected.has(`${from}>${to}`), `${from} → ${to}`);
  }
  for (const t of ["succeeded", "failed", "cancelled"] as const) assert.deepEqual(TRANSITIONS[t], []);
});
