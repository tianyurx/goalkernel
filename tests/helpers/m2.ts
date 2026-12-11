import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { FixtureRunConfig as RunConfig } from "../../src/kernel/kernel.ts";
import type { FixtureStep } from "../../src/model/fixture.ts";
import { DockerSandbox } from "../../src/execution/sandbox.ts";
import { e2eConfig, GRANT_ROOT } from "../fixtures/e2e.ts";
import { ROOT } from "./cli.ts";

/** Pinned by image id: never pulled, never a moving tag. */
export const IMAGE = process.env.GOALKERNEL_SANDBOX_IMAGE ?? "node:22-bookworm-slim";
export const DOCKER = DockerSandbox.available(IMAGE);
export const SKIP = DOCKER ? false : `docker or image ${IMAGE} not available`;
export const GAME = resolve(ROOT, "tests/fixtures/game");
export const TOOLS = ["artifact.put", "files.read", "files.list", "files.write", "project.test", "workspace.diff", "workspace.apply"];

export const M = { modelId: "fixture:standard", effort: "low", maxOutputTokens: 1000 } as const;
export const writeGrant = {
  ...GRANT_ROOT, toolIds: TOOLS, workspace: [{ scopeId: "game", access: "write" as const }],
  maySpawn: false, maxDepthRemaining: 0, maxDirectChildren: 0,
};

export function m2Config(rootObjective: string, scripts: Record<string, FixtureStep[]>, opts: { source?: string; timeoutMs?: number } = {}): RunConfig {
  const cfg = e2eConfig("solo");
  cfg.run.objective = rootObjective;
  cfg.run.requestedGrant = { ...GRANT_ROOT, toolIds: TOOLS, workspace: [{ scopeId: "game", access: "write" }] };
  cfg.policy = { slots: 2, toolIds: TOOLS };
  cfg.gateway.scripts = scripts;
  cfg.workspaces = [{ scopeId: "game", source: opts.source ?? GAME }];
  cfg.sandbox = { backend: "docker", image: IMAGE, timeoutMs: opts.timeoutMs ?? 30_000 };
  return cfg;
}

export const exec = (toolId: string, input: Record<string, unknown>) => ({ name: "execute", args: { toolId, input } });
export const wsDir = (dbDir: string, runId: string, agentId: string) => join(dbDir, "workspaces", runId, agentId, "game");

/** Append one JSON line of evidence per sandbox run (kept across runs; see docs/failures/). */
export function recordEvidence(name: string, data: unknown): void {
  const dir = resolve(ROOT, ".goalkernel/test-evidence");
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, `${name}.jsonl`), JSON.stringify({ at: new Date().toISOString(), pid: process.pid, data }) + "\n");
}
