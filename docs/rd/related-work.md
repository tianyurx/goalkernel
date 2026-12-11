# Related open-source work: what we reuse (checked 2026-12-11)

Source: a research note by the project owner (2026-12-11), with each repo's README checked by
fetch. READMEs only, no source-level review and no reproduction. Star counts
were seen on that date.

| Repo | Verified from README | License | Reuse decision |
|---|---|---|---|
| stanford-iris-lab/meta-harness | Automated search over task-specific harnesses (what to store, retrieve and show the model). Examples use **Claude Code as the proposer**. Code is "cleaned-up … not tested beyond verifying that it runs". | MIT | **Borrow the idea**: the proposer for G2 reads full prior candidates (system JSON, tool code, per-task traces and failures), not only summary scores. Proposer = Claude Code headless, as in their examples. |
| jennyzzt/dgm (Darwin Gödel Machine) | Self-modifying coding agent; every change validated on benchmarks; warns it executes untrusted model code; Docker required. | Apache-2.0 | **Borrow**: keep an **archive** of every system variant with its scores, and pick parents from the archive (not greedy hill-climbing). Do not import code: Python stack, weaker isolation than ours. |
| metauto-ai/HGM (Huxley-Gödel Machine) | Built on DGM; picks which self-modification to expand by estimating the promise of whole **subtrees (clades)**. | Apache-2.0 | **Borrow**: score a variant partly by its descendants' gains. This matches our `bootstrap_gain_per_rd_usd` metric and the G1→G2 test. |
| ShengranHu/ADAS (Meta Agent Search) | A meta agent writes new agents in code from an archive of earlier ones; warns about executing model code. | Apache-2.0 | Same archive idea as DGM; nothing extra to import. |
| lsdefine/GenericAgent | About 3K lines; 9 atomic tools plus a ~100-line loop; solved tasks are saved as reusable skills in layered memory; claims under 30K context. **Runs code on the host** with system-level control. | MIT | **Borrow**: save working procedures as skills, and keep the context small. **Reject** its execution model: our rule is no candidate code on the host. |

**Not imported, and why.** These projects are Python research code that runs
model-written code with weaker isolation than our verified container. Our kernel
already provides the ledger, grants, goal contracts and sandbox. So we reuse
their search designs, not their code.

**Name check.** `karaposu/agentkernel` and `jeffkit/recursive` already exist, which is why the public project is called GoalKernel.

## Concrete changes this leads to (G1 → G2 tooling)

1. `.goalkernel/archive/systems.jsonl`: every production-system variant scored
   by `bench.dev`. Each entry records its parent, a hash of its definition, the
   per-task dev scores, build time and cost.
2. The meta-run (the R&D agent) gets read-only access to the public dev
   experiment directories: system files, run logs and failure lists, for full
   traces in the Meta-Harness style. Sealed hidden runs live outside the repo
   (`~/.goalkernel-sealed`) and are never mounted.
3. Parent selection is left to the R&D agent; the archive gives it the data. We
   do not hard-code DGM or HGM selection, which follows directive item 2: do not
   preset the evolution algorithm.
