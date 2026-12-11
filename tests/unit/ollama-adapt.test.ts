import { test } from "node:test";
import assert from "node:assert/strict";
import { adaptCall } from "../../src/model/ollama.ts";

const offered = ["execute", "exit", "read"];

test("a granted tool called by its own name becomes an execute call", () => {
  const r = adaptCall("files.write", { input: JSON.stringify({ path: "a", content: "x" }) }, offered);
  assert.deepEqual(r, { name: "execute", args: { toolId: "files.write", input: { path: "a", content: "x" } }, adapted: true });
});

test("execute with a string-encoded input is parsed", () => {
  const r = adaptCall("execute", { toolId: "files.read", input: "{\"path\":\"a\"}" }, offered);
  assert.deepEqual(r.args, { toolId: "files.read", input: { path: "a" } });
  assert.equal(r.adapted, true);
});

test("well-formed calls and unknown names pass through untouched", () => {
  assert.deepEqual(adaptCall("exit", { summary: "s" }, offered), { name: "exit", args: { summary: "s" }, adapted: false });
  assert.equal(adaptCall("rm -rf", {}, offered).name, "rm -rf");
  assert.equal(adaptCall("execute", { toolId: "t", input: "not json" }, offered).adapted, false);
});
