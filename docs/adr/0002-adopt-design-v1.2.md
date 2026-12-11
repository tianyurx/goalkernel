# ADR 0002 — Adopt DESIGN.md v1.2 and close its M0 gaps

Status: accepted · 2026-12-11

## Context

`DESIGN.md` was replaced by the user's v1.2 baseline (Self-Bootstrapping Intelligence) and
an internal engineering brief (MVSE) was added. The earlier local additions to the v0.1 spec (§0 principle,
§3.3 capability profile, §12.3 invariance test) are superseded by v1.2's own core
propositions, §3.3 and §12.3, and were dropped rather than merged.

v1.2 keeps M0's scope but adds M0 acceptance items: economic observation events (§8.3,
§11.3), the same-agent-id model switch check (§11.2), random trees, duplicate events and
grant deadlines (internal brief §3).

## Decisions

1. **Capability evidence, not scores.** `ModelDescriptor.profile` (0–1 scores) is replaced by
   v1.2's `capabilityEvidence[]` + `latencyP50Ms`. Missing evidence is reported as an empty
   list (unknown), never as a number. Fixture evidence is labelled `fixture-synthetic-v0`.
2. **`initialModel` optional.** Omitted → `policy.defaultInitialModel`; the run-created event
   records which source was used. `RunSpec.economics` is validated and shown to every agent.
3. **Trusted header (§3.4).** Every agent receives the same general instructions plus the
   immutable original user objective next to its local objective, the economics preference,
   and its grant.
4. **Economic events.** `econ.model_call` per observed state of an attempt (settled,
   settled_upper_bound, released, held) with tokens (null = unknown), reservation, charge,
   overrun, queue and execution time, failure reason, model/effort/price version, task family.
   `syscall.done` is now written for every logical result (including rejected and cancelled
   calls). `status_changed_at` is maintained by a trigger to measure queue time.
5. **Metrics are rebuilt, not trusted.** `computeMetrics` (CLI `inspect --view metrics`,
   syscall `query_metrics`) dedupes model calls by attemptId (final state wins over held) and
   tool calls by syscall id, then cross-checks the charge against the ledger and reports any
   difference in `discrepancies`.
6. **`estimate_cost` and `query_metrics` shipped early.** §11.3 places them in M1; both are
   read-only and offline, so they are implemented now. `query_performance` and
   `record_evaluation` stay M3.
7. **Deadlines.** `spawn` rejects a child grant whose deadline is already past, and a wait's
   wake-up time is capped at the agent's grant deadline and the run deadline, so an expired
   subtree converges instead of sleeping through its deadline.

## Consequences

Schema migration 2 (agents.status_changed_at + trigger, operation_intents.effort, events
index). No new dependencies. M0 scope otherwise unchanged.
