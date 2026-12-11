// Workspace service (DESIGN §4 step 3, §7.2, M2). Every agent that holds a
// workspace grant gets its own copy ("branch") of that scope, taken from its
// parent's copy at spawn time; that snapshot is its version baseline. Output
// moves between agents only as changeset artifacts, and a parent applies a
// child's changeset explicitly with a per-file baseline check.
//
// The host never runs git or any other program over agent-writable files (a
// planted .git config or hook would execute on the host). Every host-side walk
// uses lstat and refuses to follow symlinks.
import {
  closeSync, constants, copyFileSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, readlinkSync,
  renameSync, rmSync, symlinkSync, unlinkSync, writeSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";
import { sha256 } from "../protocol/schema.ts";

export const LIMITS = { maxFiles: 2000, maxFileBytes: 1024 * 1024, maxChangesetBytes: 4 * 1024 * 1024 };

export type Manifest = Record<string, string>; // relative path → "sha256:<hex>" | "symlink"

export type Change = { path: string; baseDigest: string | null; newDigest: string | null; contentBase64: string | null };
export type Changeset = { format: "goalkernel-changeset-v1"; scopeId: string; fromAgent: string; changes: Change[] };

export class WorkspaceError extends Error {}

function walk(root: string, fn: (rel: string, abs: string, kind: "file" | "symlink") => void): void {
  let count = 0;
  const rec = (rel: string) => {
    const abs = rel ? join(root, rel) : root;
    for (const name of readdirSync(abs).sort()) {
      const r = rel ? `${rel}/${name}` : name;
      const a = join(root, r);
      const st = lstatSync(a);
      if (++count > LIMITS.maxFiles) throw new WorkspaceError(`workspace has more than ${LIMITS.maxFiles} entries`);
      if (st.isSymbolicLink()) fn(r, a, "symlink");
      else if (st.isDirectory()) rec(r);
      else if (st.isFile()) fn(r, a, "file");
      else throw new WorkspaceError(`unsupported file type at ${r}`);
    }
  };
  rec("");
}

function readNoFollow(abs: string): Buffer {
  const fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { return readFileSync(fd); } finally { closeSync(fd); }
}

export function manifest(root: string): Manifest {
  const m: Manifest = {};
  walk(root, (rel, abs, kind) => {
    if (kind === "symlink") { m[rel] = "symlink"; return; }
    const st = lstatSync(abs);
    if (st.size > LIMITS.maxFileBytes) throw new WorkspaceError(`${rel} exceeds ${LIMITS.maxFileBytes} bytes`);
    m[rel] = "sha256:" + sha256(readNoFollow(abs));
  });
  return m;
}

/** Copy a tree without following symlinks (they are recreated as symlinks and never read by the host). */
export function copyTree(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  walk(src, (rel, abs, kind) => {
    const to = join(dst, rel);
    mkdirSync(dirname(to), { recursive: true });
    if (kind === "symlink") symlinkSync(readlinkSync(abs), to);
    else copyFileSync(abs, to, constants.COPYFILE_EXCL);
  });
}

export function diff(root: string, base: Manifest, scopeId: string, fromAgent: string): Changeset {
  const now = manifest(root);
  const changes: Change[] = [];
  let bytes = 0;
  for (const p of [...new Set([...Object.keys(base), ...Object.keys(now)])].sort()) {
    const b = base[p] ?? null;
    const n = now[p] ?? null;
    if (b === n) continue;
    if (n === "symlink" || b === "symlink") throw new WorkspaceError(`symlinks cannot be delivered in a changeset (${p})`);
    let contentBase64: string | null = null;
    if (n) {
      const buf = readNoFollow(join(root, p));
      bytes += buf.length;
      if (bytes > LIMITS.maxChangesetBytes) throw new WorkspaceError("changeset too large");
      contentBase64 = buf.toString("base64");
    }
    changes.push({ path: p, baseDigest: b, newDigest: n, contentBase64 });
  }
  return { format: "goalkernel-changeset-v1", scopeId, fromAgent, changes };
}

function safeRel(p: string): string[] {
  if (typeof p !== "string" || !p || p.startsWith("/") || p.includes("\0")) throw new WorkspaceError(`bad path ${p}`);
  const segs = posix.normalize(p).split("/");
  if (segs.some((s) => s === ".." || s === "" || s === ".")) throw new WorkspaceError(`bad path ${p}`);
  return segs;
}

function currentDigest(root: string, segs: string[]): string | null {
  let cur = root;
  for (let i = 0; i < segs.length; i++) {
    cur = join(cur, segs[i]!);
    let st;
    try { st = lstatSync(cur); } catch { return null; }
    if (st.isSymbolicLink()) return "symlink";
    if (i < segs.length - 1 && !st.isDirectory()) return "not-a-directory";
    if (i === segs.length - 1 && !st.isFile()) return "not-a-file";
  }
  return "sha256:" + sha256(readNoFollow(cur));
}

export type ApplyResult = { applied: string[]; alreadyPresent: string[]; conflicts: { path: string; expected: string | null; found: string | null }[] };

/** All-or-nothing apply with a per-file baseline check. Nothing is written if any file conflicts. */
export function apply(root: string, cs: Changeset): ApplyResult {
  if (cs.format !== "goalkernel-changeset-v1" || !Array.isArray(cs.changes)) throw new WorkspaceError("not a changeset");
  const plan: { segs: string[]; change: Change }[] = [];
  const res: ApplyResult = { applied: [], alreadyPresent: [], conflicts: [] };
  for (const ch of cs.changes) {
    const segs = safeRel(ch.path);
    const found = currentDigest(root, segs);
    if (found === ch.newDigest) { res.alreadyPresent.push(ch.path); continue; }
    if (found !== ch.baseDigest) { res.conflicts.push({ path: ch.path, expected: ch.baseDigest, found }); continue; }
    if (ch.newDigest !== null) {
      const buf = Buffer.from(ch.contentBase64 ?? "", "base64");
      if ("sha256:" + sha256(buf) !== ch.newDigest) throw new WorkspaceError(`content digest mismatch for ${ch.path}`);
    }
    plan.push({ segs, change: ch });
  }
  if (res.conflicts.length) return res;
  for (const { segs, change } of plan) {
    let dir = root;
    for (const s of segs.slice(0, -1)) {
      dir = join(dir, s);
      try {
        const st = lstatSync(dir);
        if (!st.isDirectory() || st.isSymbolicLink()) throw new WorkspaceError(`${dir} is not a directory`);
      } catch (e) {
        if (e instanceof WorkspaceError) throw e;
        mkdirSync(dir);
      }
    }
    const target = join(dir, segs[segs.length - 1]!);
    if (change.newDigest === null) {
      unlinkSync(target);
    } else {
      const tmp = join(dir, `.ak-apply-${process.pid}-${Date.now()}`);
      const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
      try { writeSync(fd, Buffer.from(change.contentBase64 ?? "", "base64")); } finally { closeSync(fd); }
      renameSync(tmp, target);
    }
    res.applied.push(change.path);
  }
  return res;
}

export function removeTree(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
