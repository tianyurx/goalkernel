# ADR 0004: Goal contracts on existing primitives (DESIGN v1.5 §25)

Status: accepted for implementation (2026-12-11). Thresholds and budgets are not part of this ADR.

## Decision

- **A goal is a trusted record, not a component that thinks.**
  - Tables: `goals`, `goal_revisions` (append-only), `goal_events` (append-only), `goal_evaluations` (append-only).
  - Nothing in `src/goal/` plans, ranks, decomposes or routes.
- **The work of a goal happens in ordinary runs.**
  - `Goals.startRun` creates a normal run whose objective is the authorised objective.
  - The run's funding comes out of the goal's remaining authorised budget, in the same `BEGIN IMMEDIATE` transaction, so concurrent starts cannot over-commit.
  - Its grant must be a subset of the authorised scope. Its deadline is clipped to the goal deadline.
  - The goal contract, at the run's revision, is in every agent's trusted header.
- **Subgoals are spawned agents.**
  - Grant narrowing and the hierarchical ledger already stop them from widening budget, permissions or deadline.
  - Tests cover a spawn refused for a later deadline and one refused for more budget than the parent holds.
- **Authority is a signature, not a database flag.**
  - Ed25519 public keys are registered with one role: `goal` or `evaluator`. A key cannot hold both.
  - Private keys stay with the operator. The kernel only verifies.
  - An authorisation names the goal, the next revision, the contract sha256, the budget, the deadline and the scope. Each one can be used once.
  - Revisions also need `expectedRevision` to equal the current revision.
  - Rejected attempts are stored as `goal.revision_rejected` evidence.
- **Lifecycle.**
  - `pause` sets `runs.paused`. Drivers, including drivers in other processes, stop starting slices; in-flight turns settle normally.
  - `resume` re-verifies the signature and checks the key is not revoked, the deadline and the remaining money. On failure the goal becomes `blocked`.
  - `stop` and `expire` reuse run cancel.
  - All four are idempotent across process restarts and never settle twice.
- **Completion.**
  - Only a `reach` goal completes early, and only on an evaluator-signed evaluation of the current revision with matching rubric versions on every thresholded metric.
  - Unsigned, wrongly signed or stale-revision evaluations are stored with `trusted=0` and never change state.
  - Continuous modes (maintain, optimize, evolve, bootstrap) end at the authorised deadline.

## Rejected

- **A Goal Manager or planner module.** v1.5 forbids it, and the run, ledger and event primitives were enough.
- **An agent-facing goal syscall.** Agents can propose a contract as an artifact. Only the operator CLI can register it (`goal propose` → draft), and a draft cannot fund anything.
- **HMAC.** The verifier would hold the signing secret, so the kernel could authorise itself.

## Known limits

- A revision does not change the grants of runs already in progress, except that it can shorten their deadline. New runs use the new revision.
- Budget cannot be reduced below money already committed. To cut deeper: stop the goal and authorise a new one.
- The quality rubric is not defined yet. The example goal keeps it as `UNFROZEN`.
