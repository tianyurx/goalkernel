<p align="center"><img src="docs/assets/gk-hero.png" alt="GoalKernel: you set a signed goal, agents do the work and redesign their own system, an independent check on hidden tasks decides what is promoted" width="100%"></p>

**Goal-Driven Intelligence Evolution.** Give the system a goal, a budget and a set of permissions. AI agents then decide how to do the work, how to organise themselves and which models to use, and they redesign the system that does the work. A small trusted kernel makes sure every step is allowed, paid for, recoverable and independently checked.

[English](README.md) · [中文](README.zh-CN.md) · [Design spec v1.5 (中文)](DESIGN.md) · [Status](docs/STATUS.md)

![license](https://img.shields.io/badge/license-Apache--2.0-blue) ![node](https://img.shields.io/badge/node-%E2%89%A524-339933) ![deps](https://img.shields.io/badge/runtime%20deps-1-lightgrey) ![status](https://img.shields.io/badge/status-research%20preview-orange)

> **First domain: mini-games for [Playrill](https://playrill.app/?utm_source=github&utm_medium=readme&utm_campaign=goalkernel).**
> GoalKernel is built by the team behind Playrill, a feed of short, instantly playable mini-games. Building fun mini-games faster and cheaper is GoalKernel's first measurable goal. Every game it builds is scored in a sealed browser sandbox before anyone calls it good. [Play the games →](https://playrill.app/?utm_source=github&utm_medium=readme&utm_campaign=goalkernel)

---

## Results so far (preliminary)

<p align="center"><img src="docs/assets/gk-results.png" alt="G0 baseline vs AI-designed G1 on the same game task: 0 of 14 vs 7 of 8 qualified, mean quality 34 vs 98, median build 129 s vs 67 s" width="100%"></p>

<details>
<summary><b>Numbers, caveats and data</b></summary>

These results come from the development run of 2026-12-11 on this repo's mini-game benchmark. Every row is in [docs/results/2026-12-11-dev.jsonl](docs/results/2026-12-11-dev.jsonl).

| System | Designed by | Dev builds | Qualified | Mean Q (range) | Build time, median (range) | Model cost per game |
|---|---|---|---|---|---|---|
| G0: one local open model (35B), writes the game once, no self-test | human baseline | 14 (5 tasks × up to 3 seeds) | **0** | 34 (9–80) | 129 s (73 s – 17 min) | $0 (local) |
| **G1-clean**: Sonnet at low effort, plus a self-test-and-repair loop, plus a generic checklist | **the AI's own R&D run**, which saw only G0 and its results | 8 (8 tasks × 1 seed) | **7** | **98** (93–100) | 67 s (44 s – 6 min) | about $0.16 list-price equivalent |

- The G1 design (`benchmark/minigames/systems/g1-clean.json`) was produced by a GoalKernel R&D agent with only `bench.dev` and `bench.trace` as instruments. It was not hand-written.
- G0 and G1 differ in both model and method, so this table does not show which change mattered. The hidden-set comparison therefore also runs `g0-sonnet`, which is G0's method with G1's model.
- Fresh reproduction from this public repo: `g1-clean` built *Lantern Haul* in 47 s with 2 model calls. It qualified with 32/32 checks passed and Q = 100; that row is in the same file.
- **Not yet shown:** the preregistered comparison on the sealed hidden set (10 tasks × 3 seeds; its file hashes are committed in `benchmark/minigames/HIDDEN-MANIFEST.json`) and the G1 → G2 bootstrap run are in progress. This section will be updated with their aggregate results. Until then, treat the numbers above as a development signal, not a claim.

</details>

## Quickstart

Requires Node ≥ 24. There is one runtime dependency; TypeScript runs directly on Node, with no build step.

```bash
git clone https://github.com/tianyurx/goalkernel && cd goalkernel
npm install
```

**1. Watch a recursive agent tree run** (1 minute, no Docker, no API key, $0)

```bash
npm run demo        # Root -> A -> B with a deterministic fixture model, plus the hierarchical ledger and event log
npm run console     # http://127.0.0.1:7311/ : agent tree, models, tokens, tool calls, conversations (refreshes every 5 s)
npm test            # 71 unit, property and integration tests
npm run test:recovery   # SIGKILL at every journal boundary, then resume: same balance, no double charge
```

**2. Sign a goal and let an independent evaluator decide** (Docker, $0)

```bash
npm run bench:setup   # pull the pinned Playwright image, then prove isolation: no network, read-only, non-root, no host files
npm run demo:goal     # signed goal -> a broken game keeps it active -> the reference game completes it
```

**3. Let AI build real games and score them** (Docker plus a Claude Code login *or* `ANTHROPIC_API_KEY`; about $0.16 of model use per game)

```bash
# with a Claude Code login (subscription usage, capped at list-price equivalent):
GOALKERNEL_SUB_CAP_USD=2 npm run bench -- --system benchmark/minigames/systems/g1-clean.json \
  --tasks benchmark/minigames/tasks --only lantern-haul --seeds 1 --exp my-first-game

# or with an API key (hard cash cap; the default cap is 0, which refuses every paid call):
GOALKERNEL_PAID_CAP_USD=2 npm run bench -- --system benchmark/minigames/systems/g1-clean-api.json \
  --tasks benchmark/minigames/tasks --only lantern-haul --seeds 1 --exp my-first-game-api

npm run console      # open the experiment: agent tree, the game, per-check results
```

Compare with the baseline by swapping in `g0-sonnet.json`, which has the same model and no self-test loop. Visual scoring (V, and therefore Q) uses a local vision model through Ollama. We use `qwen3.8:27b`; set `GOALKERNEL_VISUAL_MODEL` to change it. Without it, functional checks and "qualified" still work and Q is reported as null; it is never imputed.

## How it works

Most agent frameworks fix the architecture (planner, router, critic) and let a model fill in the blanks. GoalKernel does the opposite:

- **Fixed and trusted (kernel code):** budgets, permissions, isolation, lifecycle, persistence and evaluation. These are deterministic, tested, and no model can change them.
- **Free and evolvable (AI decides):** which model to use and at what effort, whether to delegate and to whom, prompts, skills, tools, agent organisation, and the evolution method itself.

### Core principles

| Principle | What it means in practice |
|---|---|
| **Intelligence is a resource, not an identity** | An agent's identity, goal, memory, permissions and budget are independent of the model running it. Any agent can call `list_models`, `set_model` and `set_effort` to switch, escalate or downgrade mid-task. There is no hidden router. |
| **Intelligence economics** | Agents see measured capability, latency and price for every model, and they optimise cost and time across their whole subtree rather than per call. A cheap model that fails three times costs more than a strong one that succeeds once. |
| **Minimum mechanism, maximum emergence** | The kernel provides only primitives: 14 syscalls today, with memory and skill calls specified for later. Roles such as planner, reviewer or researcher appear as goals that agents give each other, not as modules. |
| **Capability evolution and pruning** | Experience becomes skills, and skills become tools. Unused or harmful capability is merged, archived or removed. Every change is reversible and regression-tested. |
| **Self-bootstrapping** | The system that builds games also designs its own successor: G0 → G1 → G2. Each generation must beat its parent on unseen tasks under equal resources. |
| **Trust is code, not prose** | Messages, model output, web pages, memory and skills may all carry malicious instructions. Permissions come only from signed grants. Candidate code never runs on the host. |

## v1.5: Goal-Driven Intelligence Evolution

The current spec ([DESIGN.md §25](DESIGN.md), in Chinese) treats the whole system as one function:

```
evolve(seed, goal, resources, constraints)
```

- **Seed:** any viable starting point: an existing coding agent, a model, a harness, a library of earlier work. Minimalism is something the system can optimise towards, not a required starting point.
- **Goal:** a versioned, signed external contract. It is not a prompt and not a module.
- **Resources and constraints:** a hierarchical budget, a deadline, model and tool allowlists, and non-negotiable safety rules.

**Goals are contracts.** A goal contract has an objective, metrics with thresholds and a frozen rubric version, stop conditions, and a reference to an immutable signed authorisation (Ed25519). Goal types combine:

| Type | Ends when |
|---|---|
| Reach | an independent evaluator confirms the threshold |
| Maintain | the authorised period ends, holding the threshold throughout |
| Optimize | the budget is spent improving a metric |
| Evolve | the deadline passes, while domain capability keeps growing |
| Bootstrap | the deadline passes, while the productivity of building successors keeps growing |

What the kernel guarantees for goals (all covered by tests):
- Only the owner's key can authorise or revise a root goal. Each authorisation is single-use and bound to a contract hash and a revision.
- Sub-goals are ordinary child runs. They cannot widen permissions, budget or deadline.
- Pausing stops new model turns, and in-flight calls settle normally. Resuming re-checks signatures, revocation, deadline and remaining budget. Restarts never double-dispatch or double-charge.
- **Only an evaluator-signed evaluation against the current revision can complete a goal.** Unsigned or stale evaluations are kept as untrusted evidence, and the agent's own opinion of its work never counts.

**How "the system got better" is measured.** Development tasks are public. A sealed hidden set is written by independent agents that the developing agents can never read. The comparison plan is **preregistered** before any hidden run ([docs/rd/preregistration-g0-g1-hidden.md](docs/rd/preregistration-g0-g1-hidden.md)). A new generation is promoted only if, on hidden tasks, mean quality improves with a paired bootstrap 95% CI above zero, **and** the qualified rate is not lower, **and** qualified games per build-hour are not lower. Failed experiments are kept and reported ([docs/failures/](docs/failures/)).

## How it compares

<p align="center"><img src="docs/assets/gk-compare.png" alt="Capability comparison of GenericAgent, Darwin Gödel Machine, HyperAgents, Meta-Harness and GoalKernel. GoalKernel today: built and tested for minimal starting architecture, independent evaluation, unified model economics, signed goal contracts and hierarchical budget limits; first evidence for rewriting its own architecture; design goals for skill evolution, meta-evolution, seed independence, continued domain improvement and generational bootstrapping." width="100%"></p>

Most self-improving agent projects focus on *how the agent changes itself*. GoalKernel's addition is the frame around that: a signed goal, a hard budget across the whole agent tree, and an evaluator the agents cannot read or influence. The marks for other projects are our reading of their public READMEs and papers, not a code-level audit. If we got one wrong, please [open an issue](https://github.com/tianyurx/goalkernel/issues).

## What's in the box

| Area | Where | Notes |
|---|---|---|
| Kernel loop: quote → reserve → turn → settle → commit | `src/kernel/` | one kind of agent; recursion depth and fan-out limits; a fair scheduler with execution slots |
| 14 syscalls | `src/kernel/dispatcher.ts` | `list_models set_model set_effort budget_status estimate_cost query_metrics spawn allocate send recv wait kill execute exit`. `remember recall forget create_skill load_skill` are specified and answer `UNSUPPORTED` for now |
| Hierarchical ledger | `src/ledger/` | microUSD integers, leaf-up close, conservation enforced by SQLite constraints |
| Permissions | `src/kernel/permissions.ts` | grants only narrow; policy intersection; audit events |
| Goal contracts | `src/goal/` | Ed25519 authority keys, revisions, pause, resume, stop and expire, evaluator-signed completion |
| Sandbox | `src/execution/`, `sandbox/` | Docker with no network, read-only root, all capabilities dropped, non-root, resource limits, a hard deadline |
| Model gateways | `src/model/` | Anthropic API, Claude Code CLI, Ollama, deterministic fixture; host-wide spend caps |
| Console C0 | `src/console/` | read-only local web page, 127.0.0.1 only |
| Mini-game benchmark | `benchmark/minigames/` | task format, browser harness, mutant calibration, quality rubric (functional, visual, playability, sound, gameplay), R&D runners |

## Roadmap

<p align="center"><img src="docs/assets/gk-roadmap.png" alt="Roadmap: v2 asks whether the AI can improve how it makes games (now: G1 beats G0 on the dev set, hidden test running); v3 whether it can build a better production system (first G2 attempt: no gain yet); v4 whether the new system builds successors faster. Later directions v5 to v12 matter only if v4 holds. An illustrative chart shows three possible paths: bootstrapping works, ordinary AI-assisted R&D, bootstrapping stalls." width="100%"></p>

Near-term engineering:

- [x] M0 kernel, hierarchical ledger, crash recovery · M2 sandbox and workspaces · v1.5 goal contracts
- [x] Verified browser sandbox · mini-game benchmark · AI-designed G1
- [ ] Sealed hidden-set comparison G0 vs G1 (running) → G1 designs G2 (bootstrap test)
- [ ] Console C1: live updates, game preview, lineage graph
- [ ] **Kernel federation:** a kernel *is* an agent. Machine, user, team and project kernels nest recursively and share only verified capabilities through their parent ([design](docs/design/console-and-kernel-federation.md))
- [ ] Options with estimates: on each task, propose 2–4 plans with time, cost, completeness and expected effect. Uncertain decisions escalate up the tree, and reach the human only at the top ([DESIGN §27](DESIGN.md))
- [ ] More domains beyond mini-games

## Standing on the shoulders of

We read these projects closely and reused their *ideas*. No code was imported, mainly because the kernel's isolation and budget guarantees are stricter than research code needs. Notes on each: [docs/rd/related-work.md](docs/rd/related-work.md).

- [Meta-Harness](https://github.com/stanford-iris-lab/meta-harness): automated harness search, where the proposer reads full traces of earlier candidates, not just their scores.
- [Darwin Gödel Machine](https://github.com/jennyzzt/dgm): an archive of every scored variant, with parents chosen from the archive. We keep ours as a git lineage, one commit per variant.
- [Huxley-Gödel Machine](https://github.com/metauto-ai/HGM): judges a variant by how much its descendants improve, which maps onto the G1 → G2 bootstrap test.
- [ADAS / Meta Agent Search](https://github.com/ShengranHu/ADAS): meta agents that write agents.
- [GenericAgent](https://github.com/lsdefine/GenericAgent): few primitives, skills saved from solved tasks, small context.
- [Pi](https://github.com/earendil-works/pi): a minimal agent core and model adapters.
- [HyperAgents](https://github.com/facebookresearch/HyperAgents): self-referential agents that also improve the procedure that improves them.
- Also relevant: [A-Evolve](https://github.com/A-EVO-Lab/a-evolve) (agentic evolution infrastructure) and [AutoSkill](https://github.com/ECNU-ICALK/AutoSkill) (skills that grow from experience).
- Reading lists we track: [Awesome-RSI](https://github.com/Valen-Team/Awesome-RSI), [awesome-recursive-self-improving-agents](https://github.com/D2I-ai/awesome-recursive-self-improving-agents).

The design spec keeps a longer reading index of 100+ repositories (DESIGN §13 and §16), covering recursive runtimes, memory and skills, harness search, open-ended learning and infrastructure.

## Contributing

GoalKernel is an early research preview, and contributions are very welcome. Good places to start:
- **New benchmark tasks.** Original mini-games with a brief, a verifier, a reference solution and mutants; see [benchmark/minigames/AUTHORING.md](benchmark/minigames/AUTHORING.md). Every task is calibrated automatically: the reference must pass and every mutant must fail.
- **New domains.** Any task family with an independent, automatic evaluator.
- **Model gateways** (OpenAI-compatible, Gemini, vLLM), **console** views, and **federation** primitives.

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. The kernel's invariants (ledger, permissions, sandbox, lifecycle) need tests with every change. Security issues: see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). Mini-game tasks in `benchmark/minigames/tasks` are original works released under the same license.
