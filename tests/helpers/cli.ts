import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { RunConfig, RunSummary } from "../../src/kernel/kernel.ts";

export const ROOT = resolve(import.meta.dirname, "../..");
const BIN = join(ROOT, "bin/goalkernel.mjs");

export function tmp(prefix = "ak-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export type CliResult = { code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string; json?: unknown };

export function cli(args: string[], env: Record<string, string> = {}): CliResult {
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", BIN, ...args], {
    cwd: ROOT, encoding: "utf8", env: { ...process.env, GOALKERNEL_FAULT: "", ...env }, timeout: 60_000,
  });
  let json: unknown;
  try { json = JSON.parse(r.stdout); } catch { /* not json */ }
  return { code: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr, json };
}

export function writeConfig(dir: string, cfg: RunConfig, name = "run.json"): string {
  const p = join(dir, name);
  writeFileSync(p, JSON.stringify(cfg, null, 2));
  return p;
}

export function summary(r: CliResult): RunSummary {
  if (!r.json) throw new Error(`no JSON output (code ${r.code}, signal ${r.signal})\n${r.stderr}\n${r.stdout}`);
  return r.json as RunSummary;
}
