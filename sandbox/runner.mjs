// GoalKernel sandbox runner. Runs INSIDE the isolated container only, mounted
// read-only at /ak. Reads one JSON request line from stdin, answers one JSON
// line on stdout. Keeps reading stdin afterwards: EOF means the kernel process
// is gone, so the runner kills its work and exits (liveness, DESIGN §7.2).
import { spawn } from "node:child_process";
import { lstatSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, renameSync, writeSync, constants } from "node:fs";
import { posix } from "node:path";

const WS = "/ws";
const MAX_READ = 256 * 1024;
const MAX_WRITE = 1024 * 1024;
let child = null;
let answered = false;

function reply(obj) {
  if (answered) return;
  answered = true;
  process.stdout.write(JSON.stringify(obj) + "\n", () => process.exit(0));
}
function fail(code, message) { reply({ ok: false, code, message }); }

/** Relative, normalised, no "..", no absolute, no NUL. Returns path segments. */
function segments(p) {
  if (typeof p !== "string" || p.length === 0 || p.length > 1024 || p.includes("\0")) throw new Error("bad path");
  if (p.startsWith("/")) throw new Error("absolute paths are not allowed");
  const norm = posix.normalize(p);
  if (norm === "." ) return [];
  const segs = norm.split("/");
  if (segs.some((s) => s === ".." || s === "")) throw new Error("path escapes the workspace");
  return segs;
}

/** Walk components with lstat; refuse symlinks anywhere on the path. */
function resolveSafe(p, { mustExist }) {
  const segs = segments(p);
  let cur = WS;
  for (let i = 0; i < segs.length; i++) {
    cur = posix.join(cur, segs[i]);
    let st;
    try { st = lstatSync(cur); } catch {
      if (mustExist) throw new Error("not found");
      return { full: posix.join(WS, ...segs), missingFrom: i, segs };
    }
    if (st.isSymbolicLink()) throw new Error("symlinks are not followed");
    if (i < segs.length - 1 && !st.isDirectory()) throw new Error("not a directory");
  }
  return { full: cur, missingFrom: -1, segs };
}

function opRead(req) {
  const { full } = resolveSafe(req.path, { mustExist: true });
  const st = lstatSync(full);
  if (!st.isFile()) throw new Error("not a regular file");
  const fd = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const buf = readFileSync(fd);
    const truncated = buf.length > MAX_READ;
    return { content: buf.subarray(0, MAX_READ).toString("utf8"), size: buf.length, truncated };
  } finally { closeSync(fd); }
}

function opWrite(req) {
  if (typeof req.content !== "string" || Buffer.byteLength(req.content) > MAX_WRITE) throw new Error("content too large");
  const r = resolveSafe(req.path, { mustExist: false });
  if (r.segs.length === 0) throw new Error("bad path");
  let dir = WS;
  for (const s of r.segs.slice(0, -1)) {
    dir = posix.join(dir, s);
    try {
      const st = lstatSync(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("not a directory");
    } catch (e) {
      if (e.message === "not a directory") throw e;
      mkdirSync(dir);
    }
  }
  const target = posix.join(WS, ...r.segs);
  try { if (!lstatSync(target).isFile()) throw new Error("target is not a regular file"); } catch (e) { if (e.message.startsWith("target")) throw e; }
  const tmp = posix.join(dir, `.ak-tmp-${process.pid}-${Date.now()}`);
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  try { writeSync(fd, req.content); } finally { closeSync(fd); }
  renameSync(tmp, target);
  return { path: r.segs.join("/"), bytes: Buffer.byteLength(req.content) };
}

function opList(req) {
  const { full } = resolveSafe(req.path ?? ".", { mustExist: true });
  if (!lstatSync(full).isDirectory()) throw new Error("not a directory");
  const entries = readdirSync(full, { withFileTypes: true }).slice(0, 500).map((d) => ({
    name: d.name, type: d.isSymbolicLink() ? "symlink" : d.isDirectory() ? "dir" : d.isFile() ? "file" : "other",
  }));
  return { entries };
}

function opTest(req) {
  const cmd = req.cmd;
  if (!Array.isArray(cmd) || cmd.length === 0 || !cmd.every((x) => typeof x === "string")) return fail("INVALID_ARGUMENT", "bad command");
  const maxLog = Math.min(req.maxLogBytes ?? 65536, 1 << 20);
  let log = "";
  let logBytes = 0;
  const add = (b) => {
    logBytes += b.length;
    if (log.length < maxLog) log += b.toString("utf8").slice(0, maxLog - log.length);
  };
  const started = Date.now();
  child = spawn(cmd[0], cmd.slice(1), {
    cwd: WS, detached: true, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: "/tmp", NODE_OPTIONS: "", CI: "1" },
  });
  child.stdout.on("data", add);
  child.stderr.on("data", add);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; killTree(); }, req.timeoutMs ?? 60000);
  child.on("error", (e) => { clearTimeout(timer); fail("UNAVAILABLE", `cannot start test command: ${e.message}`); });
  child.on("close", (code, signal) => {
    clearTimeout(timer);
    const num = (re) => { const m = re.exec(log); return m ? Number(m[1]) : null; };
    reply({
      ok: true,
      value: {
        exitCode: code, signal, timedOut, durationMs: Date.now() - started,
        pass: num(/^# pass (\d+)/m), fail: num(/^# fail (\d+)/m),
        log, logBytes, logTruncated: logBytes > log.length,
      },
    });
  });
}

function killTree() {
  if (child && child.pid) { try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } }
}

// Readiness line: the broker starts the execution clock only now, so container
// start-up contention is never mistaken for (or charged against) tool time.
process.stdout.write(JSON.stringify({ ready: true }) + "\n");

let buf = "";
let started = false;
process.stdin.on("data", (d) => {
  if (started) return;
  buf += d.toString("utf8");
  const nl = buf.indexOf("\n");
  if (nl < 0) return;
  started = true;
  let req;
  try { req = JSON.parse(buf.slice(0, nl)); } catch { return fail("INVALID_ARGUMENT", "bad request"); }
  try {
    switch (req.op) {
      case "read": return reply({ ok: true, value: opRead(req) });
      case "write": return reply({ ok: true, value: opWrite(req) });
      case "list": return reply({ ok: true, value: opList(req) });
      case "test": return opTest(req);
      default: return fail("INVALID_ARGUMENT", "unknown op");
    }
  } catch (e) {
    return fail("INVALID_ARGUMENT", e.message);
  }
});
process.stdin.on("end", () => {
  // The kernel went away: stop everything.
  killTree();
  if (!answered) { answered = true; process.exit(137); }
});
