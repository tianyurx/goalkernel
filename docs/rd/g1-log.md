# G1 research log (GoalKernel v1.5 → v2 directive)

Living record of what was tried while developing G1 from the frozen G0, why,
and what each change cost. G0 (`benchmark/minigames/systems/g0.json`) is frozen:
nothing below changes how G0 runs.

## Selection criteria for G1 (decided 2026-12-11)

A candidate is preferred only if, on the public dev tasks and at equal resources,
it improves **quality Q** (0.4 F + 0.3 V + 0.3 P; functional pass rate is never
used as quality on its own) **without** losing on **qualified games per hour**
and **cost per qualified game**. Speed is a first-class criterion (project owner, 2026-12-11: builders must also weigh output speed when choosing models). Ties go to the simpler system.

## Findings

1. **G0 failure pattern** (g0-dev-v1, firefly-lines / glow-mixer): one-shot writes
   that pass the shared-contract checks but break brief rules (glow-mixer 8/24).
   `game.check` alone cannot catch these, so the builder needs its own rule tests.
   → added `game.test` (runs the builder's own task module in the verified container).
2. **Local tool-call shape**: qwen3.5-35b-a3b called `files.write` by name and sent
   `input` as a JSON string (smoke-g1a-1). → `adaptCalls` envelope repair in the
   Ollama gateway (opt-in per system; G0 unchanged; kernel still validates).
3. **Throughput**: the local 35B-a3b builder runs ~25–30 output tok/s while the host
   is shared (load 80–280 from other threads), i.e. ~100 s per full game write.
   A self-test loop multiplies writes, so per-game build time rises from ~2 min
   (G0) toward 10+ min. → Haiku 5.5 route added (`g1h`), behind a host-wide paid
   cap; to be compared on Q, games/hour and cost once a credential is present.

## Tooling added for R&D (cost category: tool_creation / architecture)

- `game.check`, `game.test`, `bench.dev` sandboxed tools (bench.dev lets a meta-run
  score a whole production-system definition on public dev tasks only).
- Browser slot semaphore (2 host-wide) so concurrent evaluations do not starve.
- Anthropic gateway + router (`src/model/anthropic.ts`), paid-spend log
  `.goalkernel/paid-spend.jsonl`, cap `GOALKERNEL_PAID_CAP_USD` (default 0 = refuse).

## AI R&D runs (2026-12-11)

Both runs are GoalKernel runs. The R&D agent started on Sonnet via Claude Code
and could switch models. Its instruments were `bench.dev` and `bench.trace`, and
it got a goal rather than an architecture (benchmark/minigames/meta/run-meta.mjs).

| Run | Saw | Candidates benchmarked | Delivered G1 | Dev result (seed 1) | R&D usage |
|---|---|---|---|---|---|
| meta-g1-v1 (assisted) | G0 plus human attempts g1a and g1k with their smoke results | 1 | Haiku (low effort) + self-test loop + generic checklist | 6/7 qualified, mean Q 99 | 5 calls, list $0.27 |
| meta-g1-clean-v1 (clean-room) | G0 and G0's results only | 1 | **Sonnet (low effort) + game.check/game.test repair loop + generic contract checklist, 14 turns, 25 min** | 7/8 qualified, mean Q 98; builds 44–95 s, one 354 s | see cc.jsonl |

Observations:
- In the clean room the R&D agent independently found the main lever: a stronger
  builder model plus self-verification and a generic checklist. It also cut the
  turn limit, which made builds faster than G0's.
- Both runs stopped after a single benchmark, even with five hours left. Their
  reports list next steps they did not take (more seeds, Haiku for cost, a
  re-benchmark of the added checklist item). Exploration depth is a G2 research
  question: what makes the R&D agent keep investigating instead of stopping at
  "good enough"?
- On the dev set G0 qualified 0 of 10 builds. Its local model is the binding limit.

## G2 R&D on quality-v1: run meta-g2-v2 (2026-12-11, ~22:45–23:08Z)

**Setup:** G1's model (cc:sonnet, effort medium) was the researcher. Rubric quality-v1. Bench parallel 2.

**Results**
- It ran for 23 minutes: 4 model turns and 2 bench.dev calls, each on 4 tasks with 1 seed. Then it delivered.
- g2 = G1 plus a sound, visual and gameplay checklist. 4/4 qualified, Q1 89 (S 94, G 96, J 52). List cost $0.95 for 4 games.
- g2b had a heavier polish prompt. 1/4 qualified, Q1 83, J 55. It was rejected.
- It did not measure G1 under v1. The only G1 data point under v1 is one smoke game: moth-pairs, Q1 89, S 95, G 100, J 50. So there is no evidence that g2 beats G1.

**Finding:** this repeats the G1 runs. The R&D agent stops after one or two measurements and does not use its time or budget, even when told not to trust a single seed. Shallow exploration is a property of the current researcher, not of the task. It is the main obstacle to the system improving itself.

**Bottleneck it identified:** J, the model review, stays around 50. The reviewer's top fixes are an empty lower screen, richer art, distinct sounds and a win animation.
