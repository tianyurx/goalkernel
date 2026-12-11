# 2026-12-11: Docker Desktop wedged, and the broker could hang forever

**Where:** the hidden-set comparison `hidden-v1`, the G2 R&D run `meta-g2-v1`, the G0 dev seeds `g0-dev-v1`, and the H2 calibration. All of them run in the same Docker Desktop VM (5 CPUs, 8.3 GB), which is shared with other workspaces (about 13 postgres containers).

**Symptom:**
- From about 20:00Z, new containers stayed in `Created`.
- `docker kill` failed with "tried to kill container, but did not receive an exit event".
- One Playwright scoring container had a zombie PID that could not be killed.
- Even `docker run --rm node:22-bookworm-slim true` hung.
- Over 40 minutes, the hidden comparison finished 1 of 72 builds, and G2 stayed on its first `files.read`.

**Cause, part 1 (host):** the Docker VM wedged under heavy container churn. About 24 concurrent builds were running, each starting a worker container per tool call plus Playwright containers. The daemon log points at containerd/runc not delivering exit events. No GoalKernel code can fix this; restarting Docker Desktop is the remedy, and that needs the owner because it also stops other workspaces' containers.

**Cause, part 2 (ours, a liveness bug):** the earlier fix "resolve only after the container process closes" (so that no worker outlives a call) waited forever when the docker CLI client never closed. The same applied to `browser-check.ts`, which also held a browser slot while it waited, so one hung check stalled every build queued behind it.

**Fix:**
- `src/execution/sandbox.ts` and `src/execution/browser-check.ts`: after `docker kill`, a hard deadline (`HARD_DEADLINE_MS`, 20 s) SIGKILLs the docker client. This fires `close`, the call resolves with its error, and the slot is released. The container keeps its `goalkernel.run` label, so the run-end reaper (`killRun`) still targets it. A line goes to stderr.
- All three container launchers (worker, self-check, scoring) now pass `--init`, so a PID 1 reaps zombie browser processes and forwards signals.
- No security check was relaxed: same image, network none, read-only root, no capabilities, same limits.

**What was stopped (by us):**
- the stalled runner processes: `run-g2.mjs`, `hidden-compare.mjs` and the `g0-dev-v1` seeds;
- their hung docker clients;
- the H1/H2 authors were asked to pause calibration.

The results already written are kept. `hidden-compare` and `batch.mjs` resume by skipping shards that have a non-infra result.

**Scoring rule (unchanged):** a build that produced nothing because the infrastructure failed is flagged `infra` and re-run for every system alike. It does not count against the system.

**Follow-up after the Docker restart:**
- Run `npm run test:sandbox`, including the "no worker outlives the run" test, under load.
- Then resume at lower concurrency: Amendment 3 (side by side, parallel 1).

**Resolution (about 21:25Z)**
1. The owner approved the restart.
2. A graceful quit hung for more than 3 minutes, so the Docker processes were force-quit and Docker Desktop was relaunched.
3. The daemon came back in 10 s. The 13 postgres containers of other workspaces exited with code 255 and have no restart policy, so they were started again with `docker start`. All are Up.
4. `npm run test:sandbox` passed 7/7. The pinned Playwright digest is unchanged.

**One caveat seen afterwards:** right after a harness edit, one container run still executed the old file. That suggests Docker Desktop's file sharing lags briefly. Re-run the evaluation after any harness edit before trusting the result.
