# ADR 0003 — M2 isolated execution and workspace branches

Status: accepted for M2 (offline) · 2026-12-11

## Decisions

1. **Backend: Docker (Linux VM on this Mac), one short-lived container per tool call.**
   Flags: `--network none`, `--read-only` root + 64 MB `/tmp` tmpfs, `--user 1000:1000`,
   `--cap-drop ALL`, `--security-opt no-new-privileges`, memory 512 MB (no swap), 1 CPU,
   `--pids-limit 128`, `nofile 256`, `--pull never`. Mounts: the caller's workspace copy at
   `/ws` (read-only for read tools and tests) and the trusted runner at `/ak:ro`. No host
   environment is forwarded. Default seccomp profile. Image used in tests:
   `node:22-bookworm-slim` = `sha256:bea9efe10c6f25fd07a8e0f4adc508702a3873e731bd2a7582d78050fe32d575` (arm64, local).
2. **Liveness.** The container's stdin stays open for the whole call; if the kernel process
   dies the pipe closes and the runner kills its process group and exits. Abort (agent
   cancel, kill, timeout) also `docker kill`s the container. `recover` kills any container
   still labelled with the run. Tested: SIGKILL of the kernel and cross-process cancel both
   leave zero containers.
3. **Effects run outside transactions.** `execute` of an effectful tool is authorized and
   planned inside the syscall transaction, recorded as a `tool_intents` row, run outside it,
   then recorded with one logical result. An intent that started but never recorded a result
   becomes `UNAVAILABLE: outcome unknown` on recovery — never re-run (§10).
4. **Branches = per-agent copies, not git.** A child gets a copy of its parent's workspace at
   spawn; the copy's manifest is its baseline. `workspace.diff` packages changes as a
   changeset artifact (path, base digest, new digest, content). `workspace.apply` is
   all-or-nothing with a per-file baseline check; any mismatch is a `CONFLICT` and nothing is
   written. The host never runs git (or anything else) over agent-writable trees, because a
   planted `.git` config or hook would execute on the host. Host-side walks use `lstat` and
   `O_NOFOLLOW`; symlinks are never followed and cannot be delivered in a changeset.
5. **Run-level driver lease.** A run is driven by one live process (`driver_id` = pid + id,
   1 s heartbeat, 5 s TTL, dead pid ⇒ not live). `cancel` from another process only writes
   the cancel; the driver notices via a 200 ms status watch during effects and stops workers.
   `recover`/`resume` refuse while another driver is live.
6. **Tools.** `files.read`, `files.list`, `files.write`, `project.test` (isolated);
   `workspace.diff`, `workspace.apply` (host-side file service, no code execution). The
   spec's `files.patch` example maps to `files.write` + `workspace.apply`.

## Known limits

- No disk quota on the `/ws` bind mount; the runner caps each write at 1 MB and tests run
  against a read-only mount. Host-side diff caps files (2000) and changeset size (4 MB).
- Host-side diff/apply rely on no worker touching that copy concurrently (calls of one agent
  are serial; each agent has its own copy).
- Docker Desktop's VM is the isolation boundary; no user-namespace remap; no gVisor/microVM.
- No browser in the image yet: Playwright-based game checks need a pinned browser image.
