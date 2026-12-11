import { test } from "node:test";
import assert from "node:assert/strict";
import { elideSupersededWrites } from "../../src/context/context.ts";

const w = (id: string, path: string, content: string, scopeId = "game") => ({ role: "assistant", content: "", toolCalls: [{ id, name: "execute", args: { toolId: "files.write", input: { scopeId, path, content } } }] });

test("only writes replaced by a later write to the same path are stubbed", () => {
  const msgs = [w("c1", "game.html", "AAAA"), w("c2", "tests.mjs", "TT"), w("c3", "game.html", "BBBB"), w("c4", "game.html", "x", "other")];
  const out = elideSupersededWrites(msgs as never) as typeof msgs;
  assert.match(out[0]!.toolCalls[0]!.args.input.content, /superseded.*4 bytes/);
  assert.equal(out[1]!.toolCalls[0]!.args.input.content, "TT");
  assert.equal(out[2]!.toolCalls[0]!.args.input.content, "BBBB");
  assert.equal(out[3]!.toolCalls[0]!.args.input.content, "x");
  assert.equal(msgs[0]!.toolCalls[0]!.args.input.content, "AAAA", "input not mutated");
});
