# Preregistration: G0 vs G1 on the sealed hidden set

Written 2026-12-11, before any hidden-set build or evaluation. Once hidden runs
begin, this file is not edited; corrections are appended with a timestamp.

## Systems (frozen; sha256 of the JSON file)

| Role | File | sha256 |
|---|---|---|
| G0 baseline | benchmark/minigames/systems/g0.json | f12dbda750983fbd912fcee7a6a81b7d172e1314e8775729d77353705f79fd90 |
| **G1 primary** (clean-room: designed by the GoalKernel R&D run `run_71fc1c6c65094cec9ed2` with only G0 and G0's results visible) | benchmark/minigames/systems/g1-clean.json | ddcfd8b548e193c0b521f01df99b99e32e51d67dcb101d4a5995f9322a74fa0d |
| G1 secondary (assisted: R&D run `run_4803a6e765f942c8aee6`, which also saw the human-made g1a/g1k attempts) | benchmark/minigames/systems/g1-assisted.json | f5850166a6eefc8362b803493ad7b9a93b7ba00b72a74a0af316dda73cb63501 |

Only the primary comparison supports the claim "the system improved its own
game-production ability". The assisted G1 is reported separately.

## Tasks

All tasks in `~/.goalkernel-sealed/minigame-hidden-v1/{h1,h2}` that the
authoring agents report as calibrated. Their manifest hashes go into
`benchmark/minigames/HIDDEN-MANIFEST.json` before the first run. Seeds 1, 2, 3.
No R&D agent and no builder of an earlier run has had any access to them.

## Equal resource conditions

The same harness version, evaluator, visual judge, browser image and container
limits apply to all systems. Each system runs under its own JSON limits (turns,
deadline, models). Model choice is part of what is being compared, so the price
of that choice is reported, not equalised: build time and list-price-equivalent
cost for every build.

## Outcomes (computed only from sealed results, reported as aggregates)

Primary: mean quality Q per system over all hidden builds (task × seed).

Secondary:
- qualified-build rate;
- qualified games per build-hour (sum of build wall time);
- list-price-equivalent USD per qualified game;
- per-family Q.

Infrastructure failures (no model answer and nothing produced) are re-run once
for every system alike and counted in the report.

## Decision rule

G1 counts as **improved** only if all three hold:
1. mean Q exceeds G0's, with the paired (task, seed) bootstrap 95% CI of the
   difference above 0;
2. its qualified rate is not lower;
3. qualified games per build-hour are not lower.

Cost per qualified game is reported, not gated: G0 has $0 cash cost and may
have zero qualified games, which makes its cost per qualified game undefined.
A human playtest sample (the owner) is reported separately and does not change the
automatic verdict.

## Sealing

Hidden builds, evaluations and run databases are written under
`~/.goalkernel-sealed/runs/`. Only per-system and per-family aggregates leave
that directory. Per-task names may appear in the report; per-task rules,
tests and the games built from them do not.

## Amendment 1 (2026-12-11 ~11:00, before any hidden-set run)

Requested by the owner: the comparison should not wait on the slow local model.

- **New primary baseline: `g0-sonnet`** (benchmark/minigames/systems/g0-sonnet.json,
  sha256 1c3b315ca3cd45fa604c3324bd51f4c25ab5c953493b859dde46263008254c33). It is
  the G0 method unchanged (same instructions, tools and limits) with the builder
  model replaced by cc:sonnet low effort, the model G1-clean chose. The primary
  comparison G1-clean vs g0-sonnet therefore isolates the R&D agent's method
  changes from its model choice.
- **The original local G0 becomes a reference.** It runs at low priority after
  the primary comparison, and its result is reported when it finishes. G1-clean
  vs local G0 measures the whole change (model allocation plus method).
- Decision rule unchanged, applied to G1-clean vs g0-sonnet.

## Amendment 2 (2026-12-11 ~11:20)

A first launch included two hidden tasks whose calibration was not yet ok (the
runner checked only that calibration.json existed). It was stopped within
minutes. Its partial output is kept, unscored, at
`~/.goalkernel-sealed/runs/hidden-v1-aborted-uncalibrated`. The runner now
requires `ok: true`. The run restarts on the 8 calibrated tasks. The remaining
two are run for every system alike once they calibrate, before any report.
HIDDEN-MANIFEST.json records file hashes at launch time.

## Amendment 3 (2026-12-11 ~12:30)

The launch with 24 concurrent builds saturated Docker on this host: about 20
container starts were queued, and 1 build finished in 35 minutes. It was stopped.
The runner now resumes, keeping finished shards. Systems run side by side with
one build each (3 concurrent), so all systems see the same host conditions.
Hidden subsets run one after the other. Nothing about tasks, seeds, systems or
the decision rule changed.

## Amendment 4 (2026-12-11 ~22:45Z)

**What happened**
- Docker Desktop wedged at about 20:00Z. The run was stopped and Docker was restarted at about 21:25Z, with the owner's OK. Record: `docs/failures/2026-12-11-docker-wedge.md`.
- The run resumed with the same command: side by side, parallel 1. Shards already finished were kept.

**Calibration**
- pod-bloom and cove-cannon finished calibrating on real runs (`ok: true`); no check was loosened.
- HIDDEN-MANIFEST.json was regenerated: 10 of 10 tasks calibrated, task file hashes unchanged.
- Mutant file names are now hashed too. The earlier manifest, kept only in a local commit (`562a95d`), listed them. That copy was readable on the developer side, but not by the builder or R&D agents.
- As Amendment 2 requires, the two tasks run for every system before any report. The runner is simply re-invoked once the current pass ends.

**Unchanged**
- `harness.mjs` gained an opt-in `--feel` section (quality-v1 sound and gameplay probes). Without the flag it runs exactly the same cases with the same assertions.
- Every container now starts with `--init`, which reaps zombie browser processes. Isolation flags are unchanged.
- This comparison is still scored with quality-v0, and its decision rule is unchanged. quality-v1 applies from the G2-vs-G1 comparison onwards.
