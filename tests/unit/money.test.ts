import { test } from "node:test";
import assert from "node:assert/strict";
import { add, chargeFor, formatMicro, parseMicro, usd } from "../../src/protocol/money.ts";
import { KernelError } from "../../src/protocol/errors.ts";

test("parseMicro accepts canonical decimal strings only", () => {
  assert.equal(parseMicro("0"), 0);
  assert.equal(parseMicro("20000000"), 20_000_000);
  assert.equal(parseMicro(String(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);
  for (const bad of ["", "-1", "01", "1.5", "1e6", " 1", "9007199254740992", "99999999999999999", 5, null]) {
    assert.throws(() => parseMicro(bad), KernelError, `should reject ${String(bad)}`);
  }
});

test("charges always round up and never overflow silently", () => {
  assert.equal(chargeFor(0, 100_000_000), 0);
  assert.equal(chargeFor(1, 1), 1, "a fraction of a microUSD rounds up to 1");
  assert.equal(chargeFor(4000, 100_000_000), 400_000);
  assert.equal(chargeFor(333, 3_000_000), 999);
  assert.equal(chargeFor(334, 3_000_000), 1002);
  assert.throws(() => chargeFor(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), KernelError);
  assert.throws(() => add(Number.MAX_SAFE_INTEGER, 1), KernelError);
});

test("formatting", () => {
  assert.equal(formatMicro(19_350_000), "19350000");
  assert.equal(usd(19_350_000), "19.35");
  assert.equal(usd(20_000_000), "20.00");
  assert.equal(usd(650_000), "0.65");
  assert.equal(usd(1), "0.000001");
  assert.equal(usd(500_000), "0.50");
});
