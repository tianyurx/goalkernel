// Random trees and operation sequences; every transaction must preserve the
// §6.1 invariants and total-funds conservation, and every refused operation
// must leave the ledger unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocate, available, canClose, openAccount, checkInvariants, closeChild, getAccount, release, reserve, settle,
} from "../../src/ledger/ledger.ts";
import { KernelError } from "../../src/protocol/errors.ts";
import { ledgerWorld } from "../helpers/ledger-world.ts";

function prng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 2 ** 32;
  };
}

for (const seed of [1, 7, 42, 1337, 2026, 99991]) {
  test(`random ledger operations preserve invariants (seed ${seed})`, () => {
    const rnd = prng(seed);
    const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]!;
    const cap = 1 + Math.floor(rnd() * 50_000_000);
    const w = ledgerWorld(cap);
    const { s } = w;
    const parents = new Map<string, string | null>([[w.root, null]]);
    const held = new Map<string, number>();
    let resSeq = 0;
    let refused = 0;
    for (let step = 0; step < 400; step++) {
      const open = [...parents.keys()].filter((id) => !getAccount(s, id).closed);
      const before = s.all("SELECT * FROM accounts ORDER BY id");
      const op = rnd();
      try {
        if (op < 0.25 && parents.size < 40) {
          const p = pick(open);
          if (depth(parents, p) < 3) {
            const c = s.tx(() => {
              const id = openAccount(s, w.runId, `agent_s${step}`, p);
              allocate(s, p, id, Math.floor(rnd() * available(getAccount(s, p)) * 1.3), `a${step}`);
              return id;
            });
            parents.set(c, p);
          }
        } else if (op < 0.4) {
          const c = pick(open.filter((id) => parents.get(id) !== null));
          if (c) s.tx(() => allocate(s, parents.get(c)!, c, Math.floor(rnd() * 2_000_000), `t${step}`));
        } else if (op < 0.6) {
          const a = pick(open);
          const id = `r${++resSeq}`;
          const amt = Math.floor(rnd() * available(getAccount(s, a)) * 1.2);
          s.tx(() => reserve(s, a, amt, id, a, "v"));
          held.set(id, amt);
        } else if (op < 0.8 && held.size) {
          const id = pick([...held.keys()]);
          if (rnd() < 0.8) s.tx(() => settle(s, id, Math.floor(rnd() * (held.get(id)! + 1))));
          else s.tx(() => release(s, id));
          held.delete(id);
        } else {
          const leaves = open.filter((id) => parents.get(id) !== null && canClose(s, id));
          if (leaves.length) s.tx(() => closeChild(s, pick(leaves)));
        }
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        refused++;
        assert.deepEqual(s.all("SELECT * FROM accounts ORDER BY id"), before, "refused op changed state");
      }
      const v = checkInvariants(s, w.runId);
      assert.deepEqual(v, [], `step ${step}`);
    }
    assert.ok(refused > 0, "the sequence should exercise refusals");
  });
}

function depth(parents: Map<string, string | null>, id: string): number {
  let d = 0;
  for (let p = parents.get(id); p; p = parents.get(p)) d++;
  return d;
}
