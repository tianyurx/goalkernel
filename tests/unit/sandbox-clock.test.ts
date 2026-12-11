// The broker's two clocks (start-up, then tool time), with a fake `docker` on PATH.
// Regression for the 2026-12-11 intermittent failure: a slow container start
// under host load was charged against an 8 s tool limit (docs/failures/2026-12-11-sandbox-startup.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DockerSandbox } from "../../src/execution/sandbox.ts";

function fakeDocker(behaviour: { startupMs: number; ready: boolean; hang: boolean }): void {
  const dir = mkdtempSync(join(tmpdir(), "ak-fakedocker-"));
  const script = join(dir, "docker");
  writeFileSync(script, `#!/usr/bin/env node
const b = ${JSON.stringify(behaviour)};
if (process.argv[2] !== "run") process.exit(0); // "docker kill" etc.
process.stdin.on("end", () => process.exit(0));
process.stdin.resume();
setTimeout(() => {
  if (b.ready) process.stdout.write(JSON.stringify({ ready: true }) + "\\n");
  if (!b.hang) process.stdout.write(JSON.stringify({ ok: true, value: "done" }) + "\\n");
}, b.startupMs);
`);
  chmodSync(script, 0o755);
  process.env.PATH = `${dir}:${process.env.PATH}`;
}

const call = (sb: DockerSandbox) => sb.run({ op: "list" }, {
  name: "ak-test", labels: {}, mount: { dir: tmpdir(), readOnly: true }, signal: new AbortController().signal,
});

test("slow start-up is not charged against the tool limit", async () => {
  fakeDocker({ startupMs: 1500, ready: true, hang: false });
  const r = await call(new DockerSandbox({ backend: "docker", image: "x", timeoutMs: 100, startupTimeoutMs: 10_000 }));
  assert.deepEqual(r, { ok: true, value: "done" });
});

test("a worker that never becomes ready is killed at the start-up limit", async () => {
  fakeDocker({ startupMs: 0, ready: false, hang: true });
  const t0 = Date.now();
  const r = await call(new DockerSandbox({ backend: "docker", image: "x", timeoutMs: 60_000, startupTimeoutMs: 800 }));
  assert.equal(r.ok, false);
  assert.match((r as { message: string }).message, /did not start within 800 ms/);
  assert.ok(Date.now() - t0 < 5000);
});

test("after ready, the tool limit still applies in full (runaway is killed)", async () => {
  fakeDocker({ startupMs: 0, ready: true, hang: true });
  const t0 = Date.now();
  const r = await call(new DockerSandbox({ backend: "docker", image: "x", timeoutMs: 200, startupTimeoutMs: 60_000 }));
  assert.equal(r.ok, false);
  assert.match((r as { message: string }).message, /exceeded 5200 ms/);
  assert.ok(Date.now() - t0 >= 5000 && Date.now() - t0 < 9000);
});

test("a reply without the ready handshake is rejected", async () => {
  fakeDocker({ startupMs: 0, ready: false, hang: false });
  const r = await call(new DockerSandbox({ backend: "docker", image: "x", timeoutMs: 1000, startupTimeoutMs: 5000 }));
  assert.equal(r.ok, false);
  assert.match((r as { message: string }).message, /did not report ready/);
});
