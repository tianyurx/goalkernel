// Goals as versioned external contracts (DESIGN §25). Not a goal manager:
// nothing here plans, ranks or decomposes. It only records what the user
// authorised, binds runs to that authorisation, and lets an independent
// evaluator — never the agents — decide whether a Reach threshold was met.
//
// Reused primitives: a goal's work happens in ordinary runs (one agent type,
// one loop); its budget is enforced by funding run roots out of the authorised
// amount inside the same BEGIN IMMEDIATE transaction; subgoals are ordinary
// spawned agents, so grant narrowing and the hierarchical ledger already stop
// them from widening permissions, budget or deadline; stop reuses run cancel.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as edSign, verify as edVerify } from "node:crypto";
import type { GrantRequest } from "../protocol/types.ts";
import { KernelError, fail } from "../protocol/errors.ts";
import { formatMicro, parseMicro } from "../protocol/money.ts";
import { canonicalJson, grantSchema, sha256, validate, type Schema } from "../protocol/schema.ts";
import { type Store, newId } from "../store/db.ts";
import { available, getAccount } from "../ledger/ledger.ts";
import { parseDeadline, subsetViolations } from "../kernel/permissions.ts";
import type { Kernel, RunConfig, RunSummary } from "../kernel/kernel.ts";

// ---------------------------------------------------------------- contracts

export const GOAL_MODES = ["reach", "maintain", "optimize", "evolve", "bootstrap"] as const;
export type GoalMode = (typeof GOAL_MODES)[number];
export type GoalStatus = "draft" | "active" | "paused" | "completed" | "stopped" | "expired" | "blocked";
const TERMINAL: readonly GoalStatus[] = ["completed", "stopped", "expired"];

export type MetricSpec = {
  name: string;
  direction: "min" | "max"; // "max": higher is better, threshold is a floor; "min": lower is better, threshold is a ceiling
  unit: string;
  threshold?: number;
  rubricVersion: string;
  evaluationRef?: string;
};

export type GoalContract = {
  id: string;
  objective: string;
  modes: GoalMode[];
  metrics: MetricSpec[];
  stopConditions: string[];
  parentGoalRef?: string;
};

/** Signed by a key registered with role "goal". Immutable once used. */
export type GoalAuthorization = {
  kind: "goal-authorization";
  authorizationId: string;
  goalId: string;
  revision: number;
  contractSha256: string;
  budget: string; // microUSD, total across every run of this goal
  deadlineAt: string;
  grant: GrantRequest; // the widest scope any run of this goal may receive
  issuedAt: string;
};

/** Signed by a key registered with role "evaluator". */
export type GoalEvaluation = {
  kind: "goal-evaluation";
  evaluationId: string;
  goalId: string;
  revision: number;
  metrics: Record<string, { value: number; rubricVersion: string }>;
  evidence: Record<string, unknown>;
  evaluatedAt: string;
};

export type Signed<T> = { payload: T; keyId: string; signature: string };

const ident: Schema = { type: "string", pattern: "^[A-Za-z0-9_.:-]{1,128}$" };
const text: Schema = { type: "string", minLength: 1, maxLength: 16_384 };
const iso: Schema = { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,9})?Z$" };

export const metricSchema: Schema = {
  type: "object", additionalProperties: false, required: ["name", "direction", "unit", "rubricVersion"],
  properties: {
    name: ident, direction: { type: "string", enum: ["min", "max"] }, unit: { type: "string", maxLength: 64 },
    threshold: { type: "number" }, rubricVersion: ident, evaluationRef: { type: "string", maxLength: 1024 },
  },
};
export const contractSchema: Schema = {
  type: "object", additionalProperties: false, required: ["id", "objective", "modes", "metrics", "stopConditions"],
  properties: {
    id: ident, objective: text,
    modes: { type: "array", maxItems: 5, items: { type: "string", enum: GOAL_MODES } },
    metrics: { type: "array", maxItems: 32, items: metricSchema },
    stopConditions: { type: "array", maxItems: 32, items: text },
    parentGoalRef: ident,
  },
};
const authorizationSchema: Schema = {
  type: "object", additionalProperties: false,
  required: ["kind", "authorizationId", "goalId", "revision", "contractSha256", "budget", "deadlineAt", "grant", "issuedAt"],
  properties: {
    kind: { type: "string", enum: ["goal-authorization"] }, authorizationId: ident, goalId: ident,
    revision: { type: "integer", minimum: 1, maximum: 1_000_000 }, contractSha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
    budget: { type: "string", pattern: "^[0-9]{1,15}$" }, deadlineAt: iso, grant: grantSchema, issuedAt: iso,
  },
};
const evaluationSchema: Schema = {
  type: "object", additionalProperties: false,
  required: ["kind", "evaluationId", "goalId", "revision", "metrics", "evidence", "evaluatedAt"],
  properties: {
    kind: { type: "string", enum: ["goal-evaluation"] }, evaluationId: ident, goalId: ident,
    revision: { type: "integer", minimum: 1, maximum: 1_000_000 },
    metrics: { type: "object" }, evidence: { type: "object" }, evaluatedAt: iso,
  },
};

export function contractHash(c: GoalContract): string {
  return sha256(canonicalJson(c));
}

function checkContract(c: unknown): GoalContract {
  const errs = validate(contractSchema, c, "$.contract");
  if (errs.length) fail("INVALID_ARGUMENT", errs.join("; "));
  const k = c as GoalContract;
  if (!k.modes.length) fail("INVALID_ARGUMENT", "contract needs at least one mode");
  if (new Set(k.modes).size !== k.modes.length) fail("INVALID_ARGUMENT", "duplicate mode");
  if (new Set(k.metrics.map((m) => m.name)).size !== k.metrics.length) fail("INVALID_ARGUMENT", "duplicate metric name");
  if (k.modes.includes("reach") && !k.metrics.some((m) => m.threshold !== undefined)) {
    fail("INVALID_ARGUMENT", "a reach goal needs at least one metric with a threshold");
  }
  return k;
}

// ---------------------------------------------------------------- authorities

export function keyIdOf(publicKeyPem: string): string {
  const der = createPublicKey(publicKeyPem).export({ type: "spki", format: "der" });
  return "key_" + createHash("sha256").update(der).digest("hex").slice(0, 24);
}

/** Operator tool. The private key never enters the database or a workspace. */
export function keygen(): { keyId: string; publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  return { keyId: keyIdOf(publicKeyPem), publicKeyPem, privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
}

export function signDocument<T>(payload: T, privateKeyPem: string): Signed<T> {
  const key = createPrivateKey(privateKeyPem);
  const publicKeyPem = createPublicKey(key).export({ type: "spki", format: "pem" }).toString();
  const signature = edSign(null, Buffer.from(canonicalJson(payload)), key).toString("base64");
  return { payload, keyId: keyIdOf(publicKeyPem), signature };
}

export function addAuthority(s: Store, publicKeyPem: string, role: "goal" | "evaluator"): string {
  const keyId = keyIdOf(publicKeyPem);
  s.tx(() => {
    const prev = s.get<{ role: string }>("SELECT role FROM authorities WHERE key_id = ?", keyId);
    // One key, one role: the goal authority cannot also act as the independent evaluator.
    if (prev && prev.role !== role) fail("CONFLICT", `key ${keyId} is already registered as ${prev.role}`);
    if (!prev) s.run("INSERT INTO authorities (key_id, role, public_key_pem, created_at) VALUES (?,?,?,?)", keyId, role, publicKeyPem, Date.now());
  });
  return keyId;
}

export function revokeAuthority(s: Store, keyId: string): void {
  s.tx(() => s.run("UPDATE authorities SET revoked_at = coalesce(revoked_at, ?) WHERE key_id = ?", Date.now(), keyId));
}

/** Returns the payload if `doc` carries a valid signature from an unrevoked key with `role`; throws DENIED otherwise. */
export function verifySigned<T>(s: Store, doc: unknown, role: "goal" | "evaluator"): T {
  const d = doc as Partial<Signed<T>> | null;
  if (!d || typeof d !== "object" || typeof d.keyId !== "string" || typeof d.signature !== "string" || d.payload === undefined) {
    fail("DENIED", "not a signed document");
  }
  const a = s.get<{ role: string; public_key_pem: string; revoked_at: number | null }>(
    "SELECT role, public_key_pem, revoked_at FROM authorities WHERE key_id = ?", d.keyId,
  );
  if (!a) fail("DENIED", `unknown signing key ${d.keyId}`);
  if (a.revoked_at !== null) fail("DENIED", `signing key ${d.keyId} was revoked`);
  if (a.role !== role) fail("DENIED", `key ${d.keyId} has role ${a.role}, not ${role}`);
  const ok = edVerify(null, Buffer.from(canonicalJson(d.payload)), createPublicKey(a.public_key_pem), Buffer.from(d.signature, "base64"));
  if (!ok) fail("DENIED", "signature does not verify");
  return d.payload as T;
}

// ---------------------------------------------------------------- records

export type GoalRow = {
  id: string; revision: number; status: GoalStatus; status_reason: string | null; contract_json: string;
  budget: number; deadline_at: number; authorization_ref: string | null; authorization_json: string | null;
  created_at: number; updated_at: number;
};

export type GoalView = {
  id: string; revision: number; status: GoalStatus; reason: string | null; contract: GoalContract;
  authorizationRef: string | null; budget: string; deadlineAt: string | null;
  committed: string; spent: string; remaining: string;
  runs: { runId: string; revision: number; status: string; rootStatus: string; budget: string; paused: boolean }[];
  evaluations: { id: string; revision: number; evaluator: string; trusted: boolean; passed: boolean; verdict: unknown }[];
};

function goalEvent(s: Store, goalId: string, revision: number, kind: string, data: Record<string, unknown>): void {
  s.run("INSERT INTO goal_events (goal_id, revision, kind, data_json, at) VALUES (?,?,?,?,?)", goalId, revision, kind, JSON.stringify(data), Date.now());
}

function getGoal(s: Store, goalId: string): GoalRow {
  const g = s.get<GoalRow>("SELECT * FROM goals WHERE id = ?", goalId);
  if (!g) fail("INVALID_ARGUMENT", `unknown goal ${goalId}`);
  return g;
}

type GoalRunRow = { id: string; goal_revision: number; status: string; root_agent_id: string; budget: number; paused: number };

function goalRuns(s: Store, goalId: string): GoalRunRow[] {
  return s.all<GoalRunRow>("SELECT id, goal_revision, status, root_agent_id, budget, paused FROM runs WHERE goal_id = ? ORDER BY created_at, id", goalId);
}

/**
 * Money a goal has used up or locked: whole budgets of runs still active, and
 * for finished runs whatever never came back to the root (spend + held).
 */
function goalMoney(s: Store, goalId: string): { committed: number; spent: number } {
  let committed = 0;
  let spent = 0;
  for (const r of goalRuns(s, goalId)) {
    const root = s.get<{ account_id: string }>("SELECT account_id FROM agents WHERE id = ?", r.root_agent_id)!;
    const acct = getAccount(s, root.account_id);
    const notReturned = acct.funded - available(acct);
    committed += r.status === "completed" ? notReturned : acct.funded;
    spent += acct.spent + acct.closed_child_spend;
  }
  return { committed, spent };
}

// ---------------------------------------------------------------- lifecycle

/**
 * Trusted operator entry for goal state. Every mutation is a version-checked
 * transition recorded in goal_events; repeating one is a no-op, never a
 * second settlement.
 */
export class Goals {
  readonly kernel: Kernel;
  constructor(kernel: Kernel) { this.kernel = kernel; }
  private get s(): Store { return this.kernel.store; }

  /** An AI- or human-proposed goal without authority: it cannot fund or start anything. */
  propose(contractIn: unknown): GoalView {
    const c = checkContract(contractIn);
    this.s.tx(() => {
      if (this.s.get("SELECT 1 AS x FROM goals WHERE id = ?", c.id)) fail("CONFLICT", `goal ${c.id} already exists`);
      const now = Date.now();
      this.s.run(
        `INSERT INTO goals (id, revision, status, status_reason, contract_json, budget, deadline_at, created_at, updated_at)
         VALUES (?,0,'draft','proposed, not authorised',?,0,0,?,?)`, c.id, canonicalJson(c), now, now,
      );
      this.s.run("INSERT INTO goal_revisions (goal_id, revision, contract_json, budget, deadline_at, authorization_ref, created_at) VALUES (?,0,?,0,0,NULL,?)", c.id, canonicalJson(c), now);
      goalEvent(this.s, c.id, 0, "goal.proposed", { contractSha256: contractHash(c) });
    });
    return this.view(c.id);
  }

  /**
   * Create (expectedRevision 0), activate a draft (a draft is revision 0) or
   * revise a goal. The signed authorization must name exactly the
   * goal, the next revision and the hash of the contract being installed.
   * Rejections are recorded as evidence and change nothing else.
   */
  authorize(contractIn: unknown, signedAuth: unknown, expectedRevision: number): GoalView {
    const c = checkContract(contractIn);
    try {
      this.s.tx(() => this.applyAuthorization(c, signedAuth, expectedRevision));
    } catch (e) {
      if (e instanceof KernelError && this.s.get("SELECT 1 AS x FROM goals WHERE id = ?", c.id)) {
        this.s.tx(() => goalEvent(this.s, c.id, getGoal(this.s, c.id).revision, "goal.revision_rejected", {
          code: e.code, reason: e.message, expectedRevision, contractSha256: contractHash(c),
        }));
      }
      throw e;
    }
    return this.view(c.id);
  }

  private applyAuthorization(c: GoalContract, signedAuth: unknown, expectedRevision: number): void {
    const s = this.s;
    const auth = verifySigned<GoalAuthorization>(s, signedAuth, "goal");
    const ae = validate(authorizationSchema, auth, "$.authorization");
    if (ae.length) fail("INVALID_ARGUMENT", ae.join("; "));
    if (auth.goalId !== c.id) fail("DENIED", `authorization is for goal ${auth.goalId}, not ${c.id}`);
    if (auth.contractSha256 !== contractHash(c)) fail("DENIED", "authorization does not cover this contract (hash mismatch)");
    if (s.get("SELECT 1 AS x FROM goal_revisions WHERE authorization_ref = ?", auth.authorizationId)) {
      fail("DENIED", `authorization ${auth.authorizationId} was already used`);
    }
    const budget = parseMicro(auth.budget, "budget");
    const deadline = parseDeadline(auth.deadlineAt);
    if (deadline <= Date.now()) fail("DENIED", "authorization deadline already passed");
    const prev = s.get<GoalRow>("SELECT * FROM goals WHERE id = ?", c.id);
    const current = prev ? prev.revision : 0;
    if (expectedRevision !== current) fail("CONFLICT", `goal ${c.id} is at revision ${current}, not ${expectedRevision}`);
    const activatingDraft = prev?.status === "draft";
    const next = current + 1;
    if (auth.revision !== next) fail("DENIED", `authorization is for revision ${auth.revision}; next revision is ${next}`);
    if (prev && TERMINAL.includes(prev.status)) fail("CONFLICT", `goal ${c.id} is ${prev.status}; authorise a new goal instead`);
    if (prev) {
      const { committed } = goalMoney(s, c.id);
      if (budget < committed) fail("DENIED", `budget ${formatMicro(budget)} is below money already committed ${formatMicro(committed)}`);
    }
    const now = Date.now();
    const authJson = JSON.stringify(signedAuth);
    if (!prev) {
      s.run(
        `INSERT INTO goals (id, revision, status, status_reason, contract_json, budget, deadline_at, authorization_ref, authorization_json, created_at, updated_at)
         VALUES (?,1,'active',NULL,?,?,?,?,?,?,?)`, c.id, canonicalJson(c), budget, deadline, auth.authorizationId, authJson, now, now,
      );
    } else {
      const status = activatingDraft || prev.status === "blocked" ? "active" : prev.status;
      s.run(
        `UPDATE goals SET revision = ?, status = ?, status_reason = NULL, contract_json = ?, budget = ?, deadline_at = ?,
           authorization_ref = ?, authorization_json = ?, updated_at = ? WHERE id = ? AND revision = ?`,
        next, status, canonicalJson(c), budget, deadline, auth.authorizationId, authJson, now, c.id, current,
      );
      // A shortened deadline applies to work already running; a longer one does not extend it.
      s.run("UPDATE runs SET deadline_at = min(deadline_at, ?) WHERE goal_id = ? AND status != 'completed'", deadline, c.id);
    }
    s.run(
      "INSERT INTO goal_revisions (goal_id, revision, contract_json, budget, deadline_at, authorization_ref, created_at) VALUES (?,?,?,?,?,?,?)",
      c.id, next, canonicalJson(c), budget, deadline, auth.authorizationId, now,
    );
    goalEvent(s, c.id, next, !prev ? "goal.created" : activatingDraft ? "goal.activated" : "goal.revised", {
      authorizationId: auth.authorizationId, keyId: (signedAuth as Signed<unknown>).keyId, contractSha256: auth.contractSha256,
      budget, deadlineAt: auth.deadlineAt, previousRevision: current,
    });
  }

  /** Expire a goal whose authorised deadline passed. Idempotent; cancels its runs. */
  async refresh(goalId: string): Promise<GoalView> {
    const expired = this.s.tx(() => {
      const g = getGoal(this.s, goalId);
      if (g.status === "draft" || TERMINAL.includes(g.status) || Date.now() <= g.deadline_at) return false;
      this.setStatus(g, "expired", "authorised deadline passed");
      return true;
    });
    if (expired) await this.settleRuns(goalId);
    return this.view(goalId);
  }

  async pause(goalId: string, reason = "paused by operator"): Promise<GoalView> {
    await this.refresh(goalId);
    this.s.tx(() => {
      const g = getGoal(this.s, goalId);
      if (g.status === "paused") return;
      if (g.status !== "active" && g.status !== "blocked") fail("CONFLICT", `goal ${goalId} is ${g.status}`);
      this.setStatus(g, "paused", reason);
      // Drivers stop scheduling new slices; in-flight turns and tool effects finish and settle normally.
      this.s.run("UPDATE runs SET paused = 1 WHERE goal_id = ? AND status != 'completed'", goalId);
    });
    return this.view(goalId);
  }

  /** Re-checks the authorisation (signature, key not revoked, deadline) and remaining money before unpausing. */
  async resume(goalId: string): Promise<GoalView> {
    await this.refresh(goalId);
    this.s.tx(() => {
      const g = getGoal(this.s, goalId);
      if (g.status === "active") return;
      if (g.status !== "paused" && g.status !== "blocked") fail("CONFLICT", `goal ${goalId} is ${g.status}`);
      try {
        verifySigned(this.s, JSON.parse(g.authorization_json ?? "null"), "goal");
      } catch (e) {
        this.setStatus(g, "blocked", `authorisation no longer valid: ${(e as Error).message}`);
        return;
      }
      const { committed } = goalMoney(this.s, goalId);
      const runnable = this.s.all<{ id: string }>("SELECT id FROM runs WHERE goal_id = ? AND status != 'completed'", goalId);
      if (committed >= g.budget && runnable.length === 0) {
        this.setStatus(g, "blocked", "authorised budget is fully committed");
        return;
      }
      this.setStatus(g, "active", null);
      this.s.run("UPDATE runs SET paused = 0 WHERE goal_id = ?", goalId);
    });
    return this.view(goalId);
  }

  /** Stop is final for this goal. Costs already incurred stay booked; nothing is refunded twice. */
  async stop(goalId: string, reason = "stopped by operator"): Promise<GoalView> {
    this.s.tx(() => {
      const g = getGoal(this.s, goalId);
      if (TERMINAL.includes(g.status)) return;
      this.setStatus(g, "stopped", reason);
    });
    await this.settleRuns(goalId);
    return this.view(goalId);
  }

  /**
   * Start one run of this goal. The run objective is the authorised goal
   * objective; budget comes out of what the authorisation still allows; the
   * grant must fit inside the authorised scope; the deadline is clipped.
   */
  startRun(goalId: string, cfgIn: RunConfig, budgetMicro: string, opts: { runId?: string } = {}): string {
    const cfg = structuredClone(cfgIn);
    const budget = parseMicro(budgetMicro, "budget");
    return this.s.tx(() => {
      const g = getGoal(this.s, goalId);
      if (g.status !== "active") fail("DENIED", `goal ${goalId} is ${g.status}${g.status_reason ? ` (${g.status_reason})` : ""}`);
      if (Date.now() > g.deadline_at) fail("DENIED", `goal ${goalId} authorisation expired`);
      const auth = verifySigned<GoalAuthorization>(this.s, JSON.parse(g.authorization_json ?? "null"), "goal");
      const { committed } = goalMoney(this.s, goalId);
      if (committed + budget > g.budget) {
        fail("BUDGET_EXHAUSTED", `goal ${goalId}: requested ${formatMicro(budget)}, remaining ${formatMicro(g.budget - committed)}`);
      }
      const want = cfg.run.requestedGrant;
      const wantDeadline = Math.min(parseDeadline(want.deadlineAt), g.deadline_at);
      const grant: GrantRequest = { ...want, deadlineAt: new Date(wantDeadline).toISOString() };
      const v = subsetViolations(grant, auth.grant, { forSpawn: false });
      if (v.length) fail("DENIED", `run grant exceeds goal authorisation: ${v.join("; ")}`);
      const contract = JSON.parse(g.contract_json) as GoalContract;
      cfg.run = { ...cfg.run, objective: contract.objective, budget: String(budget), requestedGrant: grant };
      const runId = this.kernel.createRun(cfg, opts);
      this.s.run("UPDATE runs SET goal_id = ?, goal_revision = ? WHERE id = ?", goalId, g.revision, runId);
      goalEvent(this.s, goalId, g.revision, "goal.run_started", { runId, budget });
      return runId;
    });
  }

  /**
   * Record an evaluation. Only a valid evaluator signature over the goal's
   * current revision counts; anything else is kept as untrusted evidence and
   * can never complete the goal. A Reach goal completes when every metric
   * with a threshold is met under the contract's rubric version.
   */
  async evaluate(goalId: string, doc: unknown): Promise<GoalView> {
    await this.refresh(goalId);
    const complete = this.s.tx(() => {
      const g = getGoal(this.s, goalId);
      let trusted = true;
      let why: string | null = null;
      let ev: GoalEvaluation;
      let evaluator = "unsigned";
      try {
        ev = verifySigned<GoalEvaluation>(this.s, doc, "evaluator");
        evaluator = (doc as Signed<unknown>).keyId;
      } catch (e) {
        trusted = false;
        why = (e as Error).message;
        ev = ((doc as Signed<GoalEvaluation>)?.payload ?? doc) as GoalEvaluation;
      }
      const ee = validate(evaluationSchema, ev, "$.evaluation");
      if (ee.length) fail("INVALID_ARGUMENT", ee.join("; "));
      if (ev.goalId !== goalId) fail("INVALID_ARGUMENT", `evaluation is for goal ${ev.goalId}`);
      const existing = this.s.get<{ id: string }>("SELECT id FROM goal_evaluations WHERE id = ?", ev.evaluationId);
      if (existing) return false; // replay: already recorded, no second effect
      if (ev.revision !== g.revision) {
        trusted = false;
        why ??= `evaluation targets revision ${ev.revision}; current revision is ${g.revision} (old results do not carry over)`;
      }
      const contract = JSON.parse(g.contract_json) as GoalContract;
      const verdict = judge(contract, ev);
      const passed = trusted && verdict.allThresholdsMet;
      this.s.run(
        `INSERT INTO goal_evaluations (id, goal_id, revision, evaluator, trusted, passed, verdict_json, document_json, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        ev.evaluationId, goalId, ev.revision, evaluator, trusted ? 1 : 0, passed ? 1 : 0,
        JSON.stringify({ ...verdict, untrustedReason: why }), JSON.stringify(doc), Date.now(),
      );
      goalEvent(this.s, goalId, g.revision, "goal.evaluated", { evaluationId: ev.evaluationId, trusted, passed, untrustedReason: why });
      if (passed && contract.modes.includes("reach") && (g.status === "active" || g.status === "paused" || g.status === "blocked")) {
        this.setStatus(g, "completed", `reach thresholds met (evaluation ${ev.evaluationId})`);
        return true;
      }
      return false;
    });
    if (complete) await this.settleRuns(goalId);
    return this.view(goalId);
  }

  private setStatus(g: GoalRow, to: GoalStatus, reason: string | null): void {
    const r = this.s.run(
      "UPDATE goals SET status = ?, status_reason = ?, updated_at = ? WHERE id = ? AND status = ? AND revision = ?",
      to, reason, Date.now(), g.id, g.status, g.revision,
    );
    if (r.changes !== 1) fail("CONFLICT", `goal ${g.id} changed concurrently`);
    goalEvent(this.s, g.id, g.revision, `goal.${to}`, { from: g.status, reason });
  }

  /** Cancel every unfinished run of a goal that reached a terminal state. Safe to repeat. */
  private async settleRuns(goalId: string): Promise<RunSummary[]> {
    this.s.tx(() => this.s.run("UPDATE runs SET paused = 0 WHERE goal_id = ?", goalId));
    const out: RunSummary[] = [];
    for (const r of goalRuns(this.s, goalId)) {
      if (r.status === "completed") continue;
      out.push(await this.kernel.cancel(r.id));
    }
    return out;
  }

  history(goalId: string): { revisions: unknown[]; events: unknown[] } {
    getGoal(this.s, goalId);
    return {
      revisions: this.s.all<{ revision: number; contract_json: string; budget: number; deadline_at: number; authorization_ref: string | null }>(
        "SELECT revision, contract_json, budget, deadline_at, authorization_ref, created_at FROM goal_revisions WHERE goal_id = ? ORDER BY created_at, revision", goalId,
      ).map((r) => ({ ...r, contract_json: undefined, contract: JSON.parse(r.contract_json), budget: formatMicro(r.budget) })),
      events: this.s.all<{ seq: number; revision: number; kind: string; data_json: string; at: number }>(
        "SELECT seq, revision, kind, data_json, at FROM goal_events WHERE goal_id = ? ORDER BY seq", goalId,
      ).map((e) => ({ seq: e.seq, revision: e.revision, kind: e.kind, data: JSON.parse(e.data_json), at: e.at })),
    };
  }

  view(goalId: string): GoalView {
    const s = this.s;
    const g = getGoal(s, goalId);
    const { committed, spent } = goalMoney(s, goalId);
    return {
      id: g.id, revision: g.revision, status: g.status, reason: g.status_reason, contract: JSON.parse(g.contract_json) as GoalContract,
      authorizationRef: g.authorization_ref, budget: formatMicro(g.budget),
      deadlineAt: g.deadline_at ? new Date(g.deadline_at).toISOString() : null,
      committed: formatMicro(committed), spent: formatMicro(spent), remaining: formatMicro(Math.max(0, g.budget - committed)),
      runs: goalRuns(s, goalId).map((r) => ({
        runId: r.id, revision: r.goal_revision, status: r.status, budget: formatMicro(r.budget), paused: r.paused === 1,
        rootStatus: s.get<{ status: string }>("SELECT status FROM agents WHERE id = ?", r.root_agent_id)!.status,
      })),
      evaluations: s.all<{ id: string; revision: number; evaluator: string; trusted: number; passed: number; verdict_json: string }>(
        "SELECT id, revision, evaluator, trusted, passed, verdict_json FROM goal_evaluations WHERE goal_id = ? ORDER BY created_at, id", goalId,
      ).map((e) => ({ id: e.id, revision: e.revision, evaluator: e.evaluator, trusted: e.trusted === 1, passed: e.passed === 1, verdict: JSON.parse(e.verdict_json) })),
    };
  }
}

export type Verdict = {
  allThresholdsMet: boolean;
  metrics: { name: string; threshold: number | null; value: number | null; met: boolean | null; reason?: string }[];
};

/** Pure comparison against the contract; no weights, no reinterpretation of the rubric. */
export function judge(c: GoalContract, ev: GoalEvaluation): Verdict {
  const metrics = c.metrics.map((m) => {
    const got = ev.metrics[m.name];
    if (m.threshold === undefined) return { name: m.name, threshold: null, value: got?.value ?? null, met: null };
    if (!got || typeof got.value !== "number" || !Number.isFinite(got.value)) {
      return { name: m.name, threshold: m.threshold, value: null, met: false, reason: "not measured" };
    }
    if (got.rubricVersion !== m.rubricVersion) {
      return { name: m.name, threshold: m.threshold, value: got.value, met: false, reason: `rubric ${got.rubricVersion} ≠ contract ${m.rubricVersion}` };
    }
    const met = m.direction === "max" ? got.value >= m.threshold : got.value <= m.threshold;
    return { name: m.name, threshold: m.threshold, value: got.value, met };
  });
  const gated = metrics.filter((m) => m.met !== null);
  return { allThresholdsMet: gated.length > 0 && gated.every((m) => m.met), metrics };
}

export function newAuthorizationId(): string {
  return newId("auth");
}
