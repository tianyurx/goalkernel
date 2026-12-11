// Kernel entry: trusted run creation, driving, recovery, cancel, reconcile.
import type {
  CatalogModel, DeploymentPolicy, ModelGateway, RootGrant, RunSpec,
} from "../protocol/types.ts";
import { isTerminal } from "../protocol/types.ts";
import { fail } from "../protocol/errors.ts";
import { formatMicro, parseMicro, usd } from "../protocol/money.ts";
import { economicsSchema, grantSchema, modelPrefsSchema, validate } from "../protocol/schema.ts";
import { type Store, event, newId } from "../store/db.ts";
import { available, checkInvariants, fundRoot, getAccount, openAccount, release, subtreeSpend } from "../ledger/ledger.ts";
import { appendContext } from "../context/context.ts";
import { rescanWaits } from "../mailbox/mailbox.ts";
import { FixtureGateway, type FixtureConfig } from "../model/fixture.ts";
import { OllamaGateway, type OllamaConfig } from "../model/ollama.ts";
import { AnthropicGateway, RouterGateway, type AnthropicConfig, type RouterConfig } from "../model/anthropic.ts";
import { ClaudeCodeGateway, type ClaudeCodeConfig } from "../model/claude-code.ts";
import { effective, modelDenial, parseDeadline, rootViolations } from "./permissions.ts";
import { converge, requestTerminal } from "./lifecycle.ts";
import { applyReconciliation } from "./agent-loop.ts";
import { recordModelCall, taskFamilyOf, usageTokens } from "../economics/events.ts";
import { computeMetrics, type ExecutionMetrics } from "../economics/metrics.ts";
import { drive, type DriveOutcome } from "./scheduler.ts";
import { makeFault } from "./faults.ts";
import { markUnknownEffect } from "./agent-loop.ts";
import { DockerSandbox, type SandboxConfig } from "../execution/sandbox.ts";
import { copyTree, manifest } from "../execution/workspace.ts";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const DRIVER_TTL_MS = 5000;
import type { AgentRow, Ctx, SyscallRow } from "./ctx.ts";

export type RunConfig = {
  run: RunSpec;
  /** Initial workspace snapshots (host directories), copied for the root at run creation. */
  workspaces?: { scopeId: string; source: string }[];
  /** Isolation backend for sandboxed tools. Absent → those tools fail closed. */
  sandbox?: SandboxConfig;
  /** Label for economic observations (§8.3); not an authority. */
  taskFamily?: string;
  policy?: Partial<DeploymentPolicy>;
  models: CatalogModel[];
  gateway: FixtureConfig | OllamaConfig | AnthropicConfig | ClaudeCodeConfig | RouterConfig;
};

export type FixtureRunConfig = RunConfig & { gateway: FixtureConfig };

export function defaultGateway(cfg: RunConfig): ModelGateway {
  switch (cfg.gateway.kind) {
    case "fixture": return new FixtureGateway(cfg.models, cfg.gateway);
    case "ollama": return new OllamaGateway(cfg.models, cfg.gateway);
    case "anthropic": return new AnthropicGateway(cfg.models, cfg.gateway);
    case "claude-code": return new ClaudeCodeGateway(cfg.models, cfg.gateway);
    case "router": return new RouterGateway([
      { prefix: "ollama:", gw: new OllamaGateway(cfg.models, cfg.gateway.ollama) },
      ...(cfg.gateway.anthropic ? [{ prefix: "anthropic:", gw: new AnthropicGateway(cfg.models, cfg.gateway.anthropic) }] : []),
      ...(cfg.gateway.claudeCode ? [{ prefix: "cc:", gw: new ClaudeCodeGateway(cfg.models, cfg.gateway.claudeCode) }] : []),
    ]);
    default: throw new Error(`unknown gateway kind ${(cfg.gateway as { kind: string }).kind}`);
  }
}

export function defaultPolicy(models: CatalogModel[], p: Partial<DeploymentPolicy> = {}): DeploymentPolicy {
  return {
    version: "policy-dev-1",
    modelIds: models.map((m) => m.id),
    toolIds: ["artifact.put"],
    maxDepth: 2,
    maxAgents: 16,
    slots: 4,
    maxTurnsPerAgent: 32,
    maxModelTurnsPerRun: 256,
    maxCallsPerTurn: 16,
    maxModelSwitchesPerAgent: 8,
    maxMailBodyBytes: 16 * 1024,
    maxMailboxMessages: 256,
    maxWaitMs: 60 * 60 * 1000,
    uncertainCharge: "hold",
    ...p,
  };
}

export type AgentSummary = {
  id: string; parentId: string | null; depth: number; objective: string; status: string; model: string;
  funded: string; spent: string; subtreeSpent: string; available: string; reserved: string; accountClosed: boolean;
  exitSummary: string | null; reason: string | null;
};

export type RunSummary = {
  runId: string;
  status: string;
  outcome?: DriveOutcome;
  rootId: string;
  rootStatus: string;
  budget: string;
  rootAvailable: string;
  rootAvailableUsd: string;
  treeSpend: string;
  heldReservations: { id: string; agentId: string; amount: string }[];
  uncertainAttempts: string[];
  invariantViolations: string[];
  agents: AgentSummary[];
};

export class Kernel {
  readonly store: Store;
  private readonly gatewayFactory: (cfg: RunConfig) => ModelGateway;

  constructor(store: Store, gatewayFactory?: (cfg: RunConfig) => ModelGateway) {
    this.store = store;
    this.gatewayFactory = gatewayFactory ?? defaultGateway;
  }

  wsRoot(): string {
    return this.store.path === ":memory:" ? join(tmpdir(), "goalkernel-ws") : join(dirname(this.store.path), "workspaces");
  }

  private configOf(runId: string): RunConfig {
    const r = this.store.get<{ config_json: string }>("SELECT config_json FROM runs WHERE id = ?", runId);
    if (!r) fail("INVALID_ARGUMENT", `unknown run ${runId}`);
    return JSON.parse(r.config_json) as RunConfig;
  }

  ctx(runId: string, overrides: { fault?: Ctx["fault"] } = {}): Ctx {
    const cfg = this.configOf(runId);
    return {
      s: this.store,
      runId,
      policy: defaultPolicy(cfg.models, cfg.policy),
      catalog: cfg.models,
      gateway: this.gatewayFactory(cfg),
      now: Date.now,
      aborts: new Map(),
      fault: overrides.fault ?? makeFault(),
      sandbox: cfg.sandbox ? new DockerSandbox(cfg.sandbox) : null,
      wsRoot: this.wsRoot(),
    };
  }

  /** Trusted entry: parse the request, intersect with policy, issue the root grant and fund the hard cap. */
  createRun(cfg: RunConfig, opts: { runId?: string } = {}): string {
    const spec = cfg.run;
    const policy = defaultPolicy(cfg.models, cfg.policy);
    if (typeof spec.objective !== "string" || !spec.objective.trim()) fail("INVALID_ARGUMENT", "objective required");
    const initialModel = spec.initialModel ?? policy.defaultInitialModel;
    if (!initialModel) fail("INVALID_ARGUMENT", "no initialModel and the deployment has no defaultInitialModel");
    const ge = validate(grantSchema, spec.requestedGrant, "$.requestedGrant");
    const me = validate(modelPrefsSchema, initialModel, "$.initialModel");
    const ee = spec.economics === undefined ? [] : validate(economicsSchema, spec.economics, "$.economics");
    if (ge.length || me.length || ee.length) fail("INVALID_ARGUMENT", [...ge, ...me, ...ee].join("; "));
    const budget = parseMicro(spec.budget, "budget");
    const rv = rootViolations(spec.requestedGrant, policy);
    if (rv.length) fail("DENIED", rv.join("; "));
    const md = modelDenial(initialModel, effective(spec.requestedGrant, policy), cfg.models);
    if (md) fail(md.code, md.reason);
    const deadline = parseDeadline(spec.requestedGrant.deadlineAt);
    if (deadline <= Date.now()) fail("INVALID_ARGUMENT", "deadline already passed");

    const runId = opts.runId ?? newId("run");
    const s = this.store;
    s.tx(() => {
      const now = Date.now();
      s.run(
        `INSERT INTO runs (id, project_id, objective, status, config_json, policy_version, budget, deadline_at, created_at)
         VALUES (?,?,?,'active',?,?,?,?,?)`,
        runId, spec.projectId, spec.objective, JSON.stringify(cfg), policy.version, budget, deadline, now,
      );
      const root: RootGrant = { ...spec.requestedGrant, runId, projectId: spec.projectId, policyVersion: policy.version };
      const grantId = newId("gr");
      s.run(
        "INSERT INTO grants (id, run_id, parent_grant_id, grant_json, policy_version, created_at) VALUES (?,?,NULL,?,?,?)",
        grantId, runId, JSON.stringify(root), policy.version, now,
      );
      const agentId = newId("ag");
      s.run(
        `INSERT INTO agents (id, run_id, parent_id, objective, status, depth, grant_id, account_id, context_id, mailbox_id,
           model_id, effort, max_output_tokens, created_seq, created_at)
         VALUES (?,?,NULL,?,'runnable',0,?,?,?,?,?,?,?,1,?)`,
        agentId, runId, spec.objective, grantId, `pending_${agentId}`, `ctx_${agentId}`, `mbx_${agentId}`,
        initialModel.modelId, initialModel.effort, initialModel.maxOutputTokens, now,
      );
      const acct = openAccount(s, runId, agentId, null);
      s.run("UPDATE agents SET account_id = ? WHERE id = ?", acct, agentId);
      fundRoot(s, acct, budget, runId);
      s.run("UPDATE runs SET root_agent_id = ? WHERE id = ?", agentId, runId);
      appendContext(s, agentId, "user", { role: "user", content: spec.objective }, "entry");
      for (const w of cfg.workspaces ?? []) {
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(w.scopeId)) fail("INVALID_ARGUMENT", `bad workspace scopeId ${w.scopeId}`);
        const g = spec.requestedGrant.workspace.find((x) => x.scopeId === w.scopeId);
        if (!g) continue;
        const dir = join(this.wsRoot(), runId, agentId, w.scopeId);
        copyTree(w.source, dir);
        s.run(
          "INSERT INTO workspace_bases (agent_id, scope_id, run_id, dir, access, base_manifest_json, created_at) VALUES (?,?,?,?,?,?,?)",
          agentId, w.scopeId, runId, dir, g.access, JSON.stringify(manifest(dir)), now,
        );
        event(s, runId, agentId, "workspace.provisioned", { scopeId: w.scopeId, access: g.access });
      }
      event(s, runId, agentId, "run.created", {
        projectId: spec.projectId, workspaceSnapshotId: spec.workspaceSnapshotId, budget, policyVersion: policy.version,
        initialModel, initialModelSource: spec.initialModel ? "run" : "deployment-default",
      });
    });
    return runId;
  }

  /** A run is driven by at most one live process; its heartbeat is the run-level lease. */
  liveDriver(runId: string): string | null {
    const r = this.store.get<{ driver_id: string | null; driver_heartbeat_at: number | null }>(
      "SELECT driver_id, driver_heartbeat_at FROM runs WHERE id = ?", runId,
    );
    if (!r?.driver_id || !r.driver_heartbeat_at) return null;
    if (Date.now() - r.driver_heartbeat_at >= DRIVER_TTL_MS) return null;
    // Single-host deployment (§1): a driver whose process is gone is not live, even with a fresh heartbeat.
    const pid = Number(r.driver_id.split(":")[0]);
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
      try { process.kill(pid, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ESRCH") return null; }
    }
    return r.driver_id;
  }

  async drive(runId: string, opts: { slots?: number; fault?: Ctx["fault"] } = {}): Promise<RunSummary> {
    const ctx = this.ctx(runId, opts);
    const me = `${process.pid}:${newId("drv")}`;
    this.store.tx(() => {
      const other = this.liveDriver(runId);
      if (other) fail("CONFLICT", `run ${runId} is being driven by another process (${other})`);
      this.store.run("UPDATE runs SET driver_id = ?, driver_heartbeat_at = ? WHERE id = ?", me, Date.now(), runId);
    });
    const beat = setInterval(() => {
      this.store.tx(() => this.store.run("UPDATE runs SET driver_heartbeat_at = ? WHERE id = ? AND driver_id = ?", Date.now(), runId, me));
    }, 1000);
    try {
      const outcome = await drive(ctx, opts.slots ?? ctx.policy.slots);
      return { ...this.summary(runId), outcome };
    } finally {
      clearInterval(beat);
      this.store.tx(() => this.store.run("UPDATE runs SET driver_id = NULL, driver_heartbeat_at = NULL WHERE id = ? AND driver_id = ?", runId, me));
    }
  }

  /**
   * Restart after a crash (§10 recovery table). Expired leases are dropped;
   * reserved-but-unsent attempts are released; may-have-started attempts are
   * reconciled with the provider (held if unknown); pending waits are rescanned.
   */
  async recover(runId: string): Promise<{
    releasedLeases: number; releasedReservations: number; unknownToolCalls: number; killedWorkers: number; reconciled: Record<string, string>;
  }> {
    const ctx = this.ctx(runId);
    const s = this.store;
    const other = this.liveDriver(runId);
    if (other) fail("CONFLICT", `run ${runId} is being driven by another process (${other}); not recovering`);
    // Workers from the dead process must not outlive it.
    const killedWorkers = ctx.sandbox ? DockerSandbox.killRun(runId) : 0;
    const r = s.tx(() => {
      const unknownTools = s.all<SyscallRow>(
        `SELECT sc.* FROM tool_intents ti JOIN syscalls sc ON sc.id = ti.syscall_id
         WHERE ti.run_id = ? AND ti.state = 'started' AND sc.state != 'done'`, runId,
      );
      for (const sc of unknownTools) markUnknownEffect(ctx, sc);
      const stale = s.all<AgentRow>("SELECT * FROM agents WHERE run_id = ? AND (lease_fence IS NOT NULL OR status = 'running')", runId);
      for (const a of stale) {
        s.run(
          `UPDATE agents SET lease_fence = NULL, fence = fence + 1, state_version = state_version + 1,
             status = CASE status WHEN 'running' THEN 'runnable' ELSE status END WHERE id = ?`,
          a.id,
        );
        event(s, runId, a.id, "lease.expired", { status: a.status, fence: a.fence });
      }
      const unsent = s.all<{ id: string; reservation_id: string; agent_id: string }>(
        "SELECT id, reservation_id, agent_id FROM operation_intents WHERE run_id = ? AND state = 'reserved'", runId,
      );
      for (const it of unsent) {
        release(s, it.reservation_id);
        s.run("UPDATE operation_intents SET state = 'not_sent', updated_at = ? WHERE id = ?", Date.now(), it.id);
        event(s, runId, it.agent_id, "model.released", { attemptId: it.id, reason: "recovered before dispatch" }, it.id);
        const intent = s.get<{ model_id: string; turn_seq: number; effort: string | null }>("SELECT model_id, turn_seq, effort FROM operation_intents WHERE id = ?", it.id)!;
        const res = s.get<{ amount: number; price_version: string }>("SELECT amount, price_version FROM reservations WHERE id = ?", it.reservation_id)!;
        const ag = s.get<{ parent_id: string | null }>("SELECT parent_id FROM agents WHERE id = ?", it.agent_id)!;
        recordModelCall(s, runId, {
          attemptId: it.id, agentId: it.agent_id, parentId: ag.parent_id, taskFamily: taskFamilyOf(s, runId),
          modelId: intent.model_id, effort: intent.effort ?? "unknown", priceVersion: res.price_version, turnSeq: intent.turn_seq,
          status: "released", reserved: res.amount, charge: 0, overrun: 0, ...usageTokens(null),
          queueMs: null, execMs: null, stop: null, failure: "crashed before dispatch", source: "release",
        });
      }
      return { releasedLeases: stale.length, releasedReservations: unsent.length, unknownToolCalls: unknownTools.length, killedWorkers };
    });
    const reconciled: Record<string, string> = {};
    const started = s.all<{ id: string }>("SELECT id FROM operation_intents WHERE run_id = ? AND state = 'may_have_started'", runId);
    for (const it of started) {
      const rec = await ctx.gateway.reconcile(it.id);
      reconciled[it.id] = applyReconciliation(ctx, it.id, rec, ctx.policy.uncertainCharge === "upper_bound");
    }
    s.tx(() => rescanWaits(ctx));
    converge(ctx);
    s.tx(() => event(s, runId, null, "run.recovered", { ...r, reconciled }));
    return { ...r, reconciled };
  }

  async resume(runId: string, opts: { slots?: number } = {}): Promise<RunSummary> {
    const run = this.store.get<{ status: string }>("SELECT status FROM runs WHERE id = ?", runId);
    if (!run) fail("INVALID_ARGUMENT", `unknown run ${runId}`);
    await this.recover(runId);
    if (run.status === "completed") return { ...this.summary(runId), outcome: "completed" };
    return this.drive(runId, opts);
  }

  async cancel(runId: string): Promise<RunSummary> {
    const ctx = this.ctx(runId);
    const root = this.summary(runId).rootId;
    this.store.tx(() => requestTerminal(ctx, root, "cancelled", "cancelled by user"));
    // A live driver sees the cancel through the database and stops its workers itself.
    if (this.liveDriver(runId)) return { ...this.summary(runId), outcome: "settling" };
    return this.resume(runId);
  }

  /** Retry provider reconciliation for uncertain attempts; `conservative` books unknown ones at the reserved upper bound. */
  async reconcile(runId: string, conservative: boolean): Promise<RunSummary> {
    const ctx = this.ctx(runId);
    const ids = this.store.all<{ id: string }>(
      "SELECT id FROM operation_intents WHERE run_id = ? AND state IN ('uncertain','may_have_started')", runId,
    );
    for (const { id } of ids) applyReconciliation(ctx, id, await ctx.gateway.reconcile(id), conservative);
    converge(ctx);
    return this.summary(runId);
  }

  metrics(runId: string, opts: { scope?: "self" | "subtree" | "run"; agentId?: string } = {}): ExecutionMetrics {
    return computeMetrics(this.store, runId, opts);
  }

  summary(runId: string): RunSummary {
    const s = this.store;
    const run = s.get<{ status: string; root_agent_id: string; budget: number }>("SELECT * FROM runs WHERE id = ?", runId);
    if (!run) fail("INVALID_ARGUMENT", `unknown run ${runId}`);
    const agents = s.all<AgentRow>("SELECT * FROM agents WHERE run_id = ? ORDER BY created_seq", runId);
    const root = agents.find((a) => a.id === run.root_agent_id)!;
    const rootAcct = getAccount(s, root.account_id);
    const held = s.all<{ id: string; agent_id: string; amount: number }>(
      "SELECT id, agent_id, amount FROM reservations WHERE run_id = ? AND state = 'held'", runId,
    );
    const uncertain = s.all<{ id: string }>("SELECT id FROM operation_intents WHERE run_id = ? AND state = 'uncertain'", runId);
    return {
      runId,
      status: run.status,
      rootId: root.id,
      rootStatus: root.status,
      budget: formatMicro(run.budget),
      rootAvailable: formatMicro(available(rootAcct)),
      rootAvailableUsd: usd(available(rootAcct)),
      treeSpend: formatMicro(subtreeSpend(s, rootAcct.id)),
      heldReservations: held.map((h) => ({ id: h.id, agentId: h.agent_id, amount: formatMicro(h.amount) })),
      uncertainAttempts: uncertain.map((u) => u.id),
      invariantViolations: checkInvariants(s, runId),
      agents: agents.map((a) => {
        const ac = getAccount(s, a.account_id);
        return {
          id: a.id, parentId: a.parent_id, depth: a.depth, objective: a.objective, status: a.status, model: `${a.model_id}/${a.effort}`,
          funded: formatMicro(ac.funded), spent: formatMicro(ac.spent), subtreeSpent: formatMicro(subtreeSpend(s, ac.id)),
          available: formatMicro(available(ac)), reserved: formatMicro(ac.reserved), accountClosed: ac.closed === 1,
          exitSummary: a.exit_summary, reason: a.terminal_reason,
        };
      }),
    };
  }
}

export { isTerminal };
