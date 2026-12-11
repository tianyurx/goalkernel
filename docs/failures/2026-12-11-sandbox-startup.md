# Failure record: intermittent sandbox containment test (2026-12-11)

## Observed

`tests/sandbox/m2-isolation.test.ts` › "escape paths, network, host files, credentials and runaway code are contained" failed twice:

1. During a full `npm run test:all`, with no detail kept (the output had been filtered).
2. In loop run 1 of 4 (`.context/flake/loop.sh`), while a 2 GB `docker pull` was running. The log is `2026-12-11-sandbox-startup.log`.

In run 2 the third call (`files.read` of a symlink planted in the workspace) returned:

```
{"code":"UNAVAILABLE","message":"worker exceeded 13000 ms and was killed"}
```

The test expected `INVALID_ARGUMENT` / "symlinks are not followed". Loop runs 2 and 3 passed.

## Root cause

- The broker started the tool's time limit (`timeoutMs` 8000 + 5000 grace) when it spawned `docker run`.
- Container creation, the read-only mounts and Node start-up were therefore charged to the tool. Under host I/O contention, start-up alone exceeded 13 s.
- The result was still fail-closed: nothing leaked, and the container was killed. But the security evidence the test asks for (the symlink is refused by the runner) was not produced.

## Fix (security unchanged)

- The runner prints `{"ready":true}` as soon as it starts.
- The broker now runs two clocks:
  - **Start-up clock** (`startupTimeoutMs`, default 60 s) runs until the ready line arrives.
  - **Tool clock** (`timeoutMs` + 5 s) starts only after the ready line, unchanged.
  - Both clocks end in `docker kill`. A reply that arrives without the handshake is rejected.
- Regression tests: `tests/unit/sandbox-clock.test.ts`, using a fake `docker` binary:
  - slow start-up is not charged to the tool;
  - a worker that never becomes ready is killed at the start-up limit;
  - after ready, the full tool limit still kills a runaway;
  - a reply without the handshake is rejected.

## Not done

- No assertion in the containment test was relaxed.
- No network, filesystem or privilege check was removed.
- No limit was raised.
- The per-call tool limit (8 s in this test) and the in-container runaway kill (`timedOut`) are unchanged.

## Evidence kept

- Every containment run now appends its full call results to `.goalkernel/test-evidence/escape-probe.jsonl` (local, gitignored), so the next intermittent failure keeps its details.
- The failing log excerpt is committed next to this file.

## Second intermittent failure (loop 2, run 3 of 3, after the clock fix)

`SIGKILL of the kernel process …` expected 2 `project.test` effects marked unknown but found 1 (`.context/flake/suite-3.log`; excerpt below).

**Cause.** The test detected "two workers started" by counting containers labelled with the run. A `files.write` container that was still exiting counted as one of the two. The kernel was then killed before the second agent had started its test, so only one effect existed to be marked unknown. This is a race in the test's precondition, not a containment failure: no worker survived the kernel, and no outcome was re-run.

**Fix (stricter).** Both the cancel test and the SIGKILL test now wait until the database records **both** `project.test` effects as `started` **and** two containers are running. The assertions after the kill are unchanged.

```
✖ SIGKILL of the kernel process: workers die with it; resume records unknown outcomes, never re-runs them
  actual: [ 'unknown' ]   expected: [ 'unknown', 'unknown' ]   (m2-isolation.test.ts:276)
```

## Third finding (loop-3, 2026-12-11 ~09:50, load average 112–280)

Run 2 of 4 failed `two children change separate branches…` at the final
assertion `no worker outlives the run` (1 !== 0). Cause: the broker resolved a
tool call as soon as the worker's reply line arrived, while the container was
still exiting. Under heavy host load that window is long enough for the run to
finish with one container still listed. That is a real (if brief) violation of
the invariant, not a test artefact.

Fix (src/execution/sandbox.ts): after a reply the broker now waits for the
docker process to close; if it has not closed within 10 s it is `docker kill`ed;
the call never resolves before the container is gone. The assertion is unchanged.

All four loop-3 runs also failed `sandboxed tools are registered but refuse to
run without a backend` because the expected list predates the new isolated
tools (`game.check`, `game.test`, `bench.dev`). The list was updated; each new
tool fails closed with UNAVAILABLE when no backend is configured (same check).
Logs: .context/flake/suite-{1..4}.log (loop-3).

## Loop-4 (after the fixes above), 3 runs

Runs 1 and 3 clean. Run 2 failed in the cancel test because the test process
loaded `src/model/anthropic.ts` while it was being edited (a TypeScript
parameter property, rejected by Node's strip-only loader, existed for a few
minutes before being rewritten). Not a sandbox fault; recorded here so the run
count stays honest. A fresh loop is run once the tree is quiet.
Log: docs/failures/logs/2026-12-11-loop4-run2.log

## Loop-5 (tree quiet, host loaded by R&D bench runs), 3 runs

All 3 runs clean: 0 failing tests, with no assertion or limit relaxed. Status: the
start-up clock fix, the stricter cancel/SIGKILL preconditions and the
"resolve only after the container exits" fix hold under concurrent load.
