# Status

_Last updated: 2026-12-11. This page tracks gates and evidence; the README has the summary._

| Gate | State | Evidence |
|---|---|---|
| M0 kernel: recursive delegation, scheduler, hierarchical ledger, crash recovery | done | `npm test`, `npm run test:recovery` |
| M2 isolation: Docker sandbox, per-agent workspace branches, changeset hand-off | done | `npm run test:sandbox`, [ADR 0003](adr/0003-m2-isolation.md) |
| v1.5 goal contracts: signed authorisation, revisions, pause, resume, stop, expire, evaluator-signed completion | done | `tests/integration/goals.test.ts`, `npm run demo:goal`, [ADR 0004](adr/0004-goal-contracts.md) |
| Model gateways: Anthropic API, Claude Code CLI, Ollama, fixture; host-wide spend caps | done | `src/model/`, `tests/unit/*gateway*` |
| Verified Linux browser sandbox (pinned Playwright image, no network) | done | `npm run bench:setup` |
| Mini-game benchmark: task format, mutant calibration, quality rubric v0 and v1 draft (functional, visual, playability, sound, gameplay) | done (rubric weights are drafts) | `benchmark/minigames/` |
| G0 baseline on dev tasks | done | local open model: 0/10 qualified |
| G1 designed by the AI's own R&D run (clean room) | done | `systems/g1-clean.json`: dev 7/8 qualified, mean Q 98 |
| Sealed hidden set (10 tasks, independent authors) | done | kept private by design; only hashes are recorded |
| **G0 vs G1 on the hidden set** (preregistered) | **running** | [preregistration](rd/preregistration-g0-g1-hidden.md) |
| **G1 → G2 bootstrap** | **running** | [R&D log](rd/g1-log.md) |
| Console C0 (read-only local web page) | done | `npm run console` |
| Console C1, kernel federation, options with estimates and upward escalation | designed | [federation design](design/console-and-kernel-federation.md), DESIGN §26–§27 |

## Known limitations

- The visual judge needs a local vision model (Ollama). Without one, Q is reported as null; it is never imputed.
- Human playtest calibration of the quality-v1 weights has not happened yet.
- The R&D agents explored shallowly: both G1 runs delivered after benchmarking a single candidate. Exploration depth is an open research question for G2.
- One host, one SQLite file per run. Cross-machine federation is design only.

Failures are recorded, not hidden: [docs/failures/](failures/).
