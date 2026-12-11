import { fail } from "./errors.ts";

/** 1 USD = 1,000,000 microUSD (§3). */
export const MICRO_PER_USD = 1_000_000;
const MICRO_PATTERN = /^(0|[1-9][0-9]*)$/;

export function assertMicro(n: number, what = "amount"): number {
  if (!Number.isSafeInteger(n) || n < 0) fail("INVALID_ARGUMENT", `${what} out of integer range`);
  return n;
}

/** Parse a JSON MicroUSD string. Rejects signs, decimals, leading zeros and values beyond 2^53-1. */
export function parseMicro(s: unknown, what = "amount"): number {
  if (typeof s !== "string" || s.length > 16 || !MICRO_PATTERN.test(s)) {
    fail("INVALID_ARGUMENT", `${what} must be a decimal microUSD string`);
  }
  const n = Number(s);
  return assertMicro(n, what);
}

export function formatMicro(n: number): string {
  assertMicro(n);
  return String(n);
}

export function add(a: number, b: number): number {
  const r = a + b;
  if (!Number.isSafeInteger(r)) fail("INVALID_ARGUMENT", "integer overflow");
  return r;
}

export function sub(a: number, b: number): number {
  const r = a - b;
  if (!Number.isSafeInteger(r)) fail("INVALID_ARGUMENT", "integer overflow");
  return r;
}

/** Charge for `tokens` at `pricePerMTok` microUSD per million tokens, always rounded up. */
export function chargeFor(tokens: number, pricePerMTok: number): number {
  if (!Number.isSafeInteger(tokens) || tokens < 0) fail("INVALID_ARGUMENT", "token count out of range");
  assertMicro(pricePerMTok, "price");
  const num = BigInt(tokens) * BigInt(pricePerMTok);
  const q = (num + 999_999n) / 1_000_000n;
  if (q > BigInt(Number.MAX_SAFE_INTEGER)) fail("INVALID_ARGUMENT", "charge overflow");
  return Number(q);
}

/** Human display, e.g. 19350000 -> "19.35". Never used for accounting. */
export function usd(n: number): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  const whole = Math.floor(a / MICRO_PER_USD);
  const frac = String(a % MICRO_PER_USD).padStart(6, "0").replace(/0+$/, "");
  return `${sign}${whole}${frac ? "." + (frac.length < 2 ? frac.padEnd(2, "0") : frac) : ".00"}`;
}
