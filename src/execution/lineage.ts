// Git-backed lineage of production-system variants (local repo, never pushed).
// One commit per scored variant: tree = system.json + scores.json; the
// parent commit is the variant's declared parent, so `git log --graph` is the
// evolution tree and `git diff sys/g1-clean sys/g2` shows what a generation changed.
// Only the kernel host writes here, and only data (JSON); agents never run git.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

export const LINEAGE = resolve(import.meta.dirname, "../../.goalkernel/lineage");

function git(args: string[], input?: string): string {
  return execFileSync("git", args, {
    cwd: LINEAGE, input, encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "goalkernel", GIT_AUTHOR_EMAIL: "goalkernel@localhost", GIT_COMMITTER_NAME: "goalkernel", GIT_COMMITTER_EMAIL: "goalkernel@localhost" },
  }).trim();
}

function ensureRepo(): void {
  if (existsSync(join(LINEAGE, ".git"))) return;
  mkdirSync(LINEAGE, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: LINEAGE });
}

const ref = (id: string) => `refs/heads/sys/${id}`;
const safeId = (id: string) => { if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error(`bad system id ${id}`); return id; };

/** Commit one variant; returns the commit id. Parent resolved by id (latest commit of that variant). */
export function lineageCommit(id: string, parent: string | null, systemJson: string, scores: unknown, message: string): string {
  ensureRepo();
  safeId(id);
  const sysBlob = git(["hash-object", "-w", "--stdin"], systemJson);
  const scoreBlob = git(["hash-object", "-w", "--stdin"], JSON.stringify(scores, null, 2) + "\n");
  // Fixed paths, so `git diff sys/a sys/b` is a line diff of the definitions.
  const tree = git(["mktree"], `100644 blob ${scoreBlob}\tscores.json\n100644 blob ${sysBlob}\tsystem.json\n`);
  const parents: string[] = [];
  for (const p of [id, parent]) {
    if (!p) continue;
    try { parents.push(git(["rev-parse", "--verify", "-q", ref(safeId(p))])); } catch { /* unknown parent */ }
  }
  const uniq = [...new Set(parents)];
  const commit = git(["commit-tree", tree, ...uniq.flatMap((p) => ["-p", p]), "-m", message]);
  git(["update-ref", ref(id), commit]);
  return commit;
}

export function lineageTag(name: string, id: string): void {
  ensureRepo();
  git(["tag", "-f", name, ref(safeId(id))]);
}
