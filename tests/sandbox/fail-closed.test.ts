// M0 has no Linux isolation backend: anything that would execute untrusted code
// must fail closed, while the pure kernel keeps working (§7.2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { calls, rootOnly, runInProcess } from "../helpers/inproc.ts";
import { TOOLS } from "../../src/execution/tools.ts";

test("sandboxed tools are registered but refuse to run without a backend", async () => {
  const isolated = Object.values(TOOLS).filter((t) => t.isolated).map((t) => t.id);
  assert.deepEqual(isolated.sort(), ["bench.dev", "files.list", "files.read", "files.write", "game.check", "game.test", "project.test"]);
  const { store, runId, summary } = await runInProcess(rootOnly(
    [
      { calls: [
        { name: "execute", args: { toolId: "project.test", input: { scopeId: "ws-root" } } },
        { name: "execute", args: { toolId: "files.read", input: { scopeId: "ws-root", path: "../../etc/passwd" } } },
        { name: "execute", args: { toolId: "net.fetch", input: { url: "http://169.254.169.254/" } } },
      ] },
      { calls: [{ name: "exit", args: { summary: "done" } }] },
    ],
    (c) => {
      c.policy = { ...c.policy, toolIds: ["artifact.put", "project.test", "files.read"] };
      c.run.requestedGrant = { ...c.run.requestedGrant, toolIds: ["artifact.put", "project.test", "files.read"] };
    },
  ));
  const codes = calls(store, runId).slice(0, 3).map((c) => c.result.error?.code);
  assert.deepEqual(codes, ["UNAVAILABLE", "UNAVAILABLE", "DENIED"]);
  assert.equal(summary.rootStatus, "succeeded");
});

test("a grant cannot name a tool the deployment policy does not allow", async () => {
  await assert.rejects(
    runInProcess(rootOnly([], (c) => {
      c.run.requestedGrant = { ...c.run.requestedGrant, toolIds: ["artifact.put", "shell.exec"] };
    })),
    /DENIED: tool shell.exec not allowed by policy/,
  );
});
