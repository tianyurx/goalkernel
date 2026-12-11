import { test } from "node:test";
import assert from "node:assert/strict";
import { SYSCALL_SCHEMAS, canonicalJson, checkJsonBounds, validate } from "../../src/protocol/schema.ts";
import { GRANT_B } from "../fixtures/e2e.ts";

test("spawn args: valid fixture passes; unknown fields and bad amounts are rejected", () => {
  const good = { objective: "x", grant: GRANT_B, budget: "200000", model: { modelId: "fixture:standard", effort: "low", maxOutputTokens: 1500 } };
  assert.deepEqual(validate(SYSCALL_SCHEMAS.spawn!, good), []);
  assert.ok(validate(SYSCALL_SCHEMAS.spawn!, { ...good, callerId: "root" }).some((e) => e.includes("unknown field")));
  assert.ok(validate(SYSCALL_SCHEMAS.spawn!, { ...good, budget: 200000 }).length > 0);
  assert.ok(validate(SYSCALL_SCHEMAS.spawn!, { ...good, budget: "-5" }).length > 0);
  assert.ok(validate(SYSCALL_SCHEMAS.spawn!, { ...good, grant: { ...GRANT_B, superuser: true } }).length > 0);
  assert.ok(validate(SYSCALL_SCHEMAS.spawn!, { ...good, grant: { ...GRANT_B, deadlineAt: "tomorrow" } }).length > 0);
});

test("wait condition must match exactly one shape", () => {
  const w = SYSCALL_SCHEMAS.wait!;
  assert.deepEqual(validate(w, { condition: { kind: "mail", afterSeq: 0 }, timeoutMs: 10 }), []);
  assert.deepEqual(validate(w, { condition: { kind: "children", childIds: ["ag_1"], mode: "all" }, timeoutMs: 10 }), []);
  assert.ok(validate(w, { condition: { kind: "children", afterSeq: 0 }, timeoutMs: 10 }).length > 0);
  assert.ok(validate(w, { condition: { kind: "mail", afterSeq: 0 } }).length > 0);
});

test("bounds: size, depth, Unicode", () => {
  let deep: unknown = 1;
  for (let i = 0; i < 40; i++) deep = [deep];
  assert.match(checkJsonBounds(deep) ?? "", /nested/);
  assert.match(checkJsonBounds("x".repeat(300_000)) ?? "", /too large/);
  assert.ok(validate({ type: "string" }, "\uD800").some((e) => e.includes("Unicode")));
});

test("canonical JSON is key-order independent", () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] }), canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
});
