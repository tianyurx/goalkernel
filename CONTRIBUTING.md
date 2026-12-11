# Contributing to GoalKernel

Thanks for helping! GoalKernel is a research preview, so expect APIs to move.

## Ground rules

1. **Kernel invariants are sacred.** Changes to the ledger, permissions, sandbox, lifecycle or persistence (`src/ledger`, `src/kernel`, `src/execution/sandbox.ts`, `src/store`, `src/goal`) need tests that pin the invariant down. Relevant tests include `tests/property/*`, `tests/recovery/*` and `tests/sandbox/*`. Never relax a safety assertion to make a test pass. Fix the cause, or record the failure in `docs/failures/`.
2. **No fixed cognitive modules.** Please don't add a hard-coded planner, router, critic or tool manager to the kernel. Roles belong to agents, as goals they give each other. The kernel supplies trustworthy data and enforcement, and models decide (DESIGN §0, §21).
3. **Candidate code never runs on the host.** Anything a model writes runs only inside the verified container.
4. **Evaluation stays independent.** A builder must never see a verifier, reference solution, mutants or hidden tasks.

## Development

```bash
npm install
npm run check          # strict TypeScript
npm test               # unit, property and integration
npm run test:recovery  # crash at every journal boundary
npm run test:sandbox   # needs Docker
```

Node ≥ 24 runs the `.ts` sources directly. There is no build step.

## Good first contributions

- **Benchmark tasks:** see `benchmark/minigames/AUTHORING.md`. Your task must pass `node benchmark/minigames/author-check.mjs <taskDir>`: the reference passes every case, and every mutant fails at least one. Keep games original. Common mechanics are fine; recreations of existing commercial games are not.
- **Model gateways:** implement `ModelGateway` (`src/protocol/types.ts`) with honest price quotes and a request log for `reconcile`.
- **Console:** read-only views over the events table (`src/console/`).
- **Docs:** English translations of DESIGN.md sections.

## Pull requests

- Keep PRs focused and include the test output.
- Explain *why* the change is needed. If it changes measured behaviour (quality, speed, cost), include before and after numbers on the dev tasks.
- By contributing you agree your work is licensed under Apache-2.0.
