# ADR 0001 — M0 runtime choices

Status: accepted for M0 · 2026-12-11

## Decisions

1. **Node ≥ 24, TypeScript run directly (type stripping), no build step.** `tsc` is used
   only for `npm run check`. Sources use erasable syntax only and `.ts` import extensions.
   DESIGN.md §2 asks to pin Node from the chosen Pi release's `engines` (Pi main declares
   `>=22.19.0`); that pin is revisited in M1 when Pi is actually added. Dev machine: 24.14.1.
2. **`node:sqlite` (built in) instead of a native SQLite binding.** No native dependencies.
   WAL, `synchronous=FULL`, foreign keys, `BEGIN IMMEDIATE` for every write transaction,
   `busy_timeout` for multi-process contention. The module still prints an
   ExperimentalWarning on Node 24, which the CLI and test scripts suppress.
3. **No Pi in M0.** `ModelGateway` is implemented by `FixtureGateway` only. The interface
   from §3 gains one method, `reconcile(attemptId)`, because the §10 recovery table needs a
   way to ask the provider what happened to an attempt whose response was lost.
4. **Amounts are JS safe integers** (≤ 2^53−1 microUSD ≈ 9 billion USD) with checked
   arithmetic, and BigInt only for price × tokens. DB `CHECK` constraints enforce
   `available ≥ 0` per account; ledger and event tables are append-only via triggers.
5. **Overrun handling.** If a provider charges more than the reservation, the reserved part
   is booked as spend, the excess is written as an explicit `overrun` ledger entry, and the
   run's new spending halts. The account row never goes negative, the excess is never
   hidden (§6.2).
6. **Uncertain model charges** default to `hold` (reservation stays, account cannot close,
   run reports `settling`). `goalkernel reconcile --conservative` or policy
   `uncertainCharge: "upper_bound"` books them at the quote.
7. **Exit is delivered as mail.** A child's terminal result (summary + artifacts) is
   delivered to the parent's mailbox as a `kind: "exit"` message, so the parent reads it
   with `recv` after `wait` wakes it.
8. **M0 tool surface.** `execute` has one in-process tool, `artifact.put` (content-addressed
   blob, no side effects outside the DB). `files.read`, `files.patch` and `project.test` are
   registered as sandboxed and fail closed with `UNAVAILABLE` until the M2 executor.
   `remember`/`recall`/`forget`/`create_skill`/`load_skill` validate and answer `UNSUPPORTED`.
9. **Context projection** is the full durable history behind a kernel-written header. A
   projection that would not fit the model window fails the agent explicitly; compaction is
   later work.
10. **Fault injection** via `GOALKERNEL_FAULT=point[@objectivePrefix][#n]`, which SIGKILLs
    the process at `after_reserve`, `after_dispatch`, `before_settle`, `after_settle`,
    `before_syscall` or `after_syscall`.

## Not in M0

Pi adapter, real providers, streaming, the sandbox executor, workspaces and patches,
memory and skills, policy revocation (policy version is recorded but static), the
mini-game benchmark.
