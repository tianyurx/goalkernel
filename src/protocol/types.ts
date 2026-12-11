// Protocol types from DESIGN.md §3. Amounts cross JSON boundaries as decimal
// strings (MicroUSD) and live in the DB / domain as checked safe integers.

export type Id = string;
export type MicroUSD = string;
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Effort = "none" | "low" | "medium" | "high";
export type Status =
  | "runnable" | "running" | "waiting" | "cancelling"
  | "succeeded" | "failed" | "cancelled";
export type TerminalStatus = "succeeded" | "failed" | "cancelled";

export type ModelPrefs = {
  modelId: string;
  effort: Effort;
  maxOutputTokens: number;
};

export type WorkspaceGrant = { scopeId: Id; access: "read" | "write" };

export type GrantRequest = {
  toolIds: string[];
  modelIds: string[];
  workspace: WorkspaceGrant[];
  memory: "none" | "read" | "write";
  mayDraftSkill: boolean;
  maySpawn: boolean;
  maxEffort: Effort;
  maxDepthRemaining: number;
  maxDirectChildren: number;
  maxOutputTokens: number;
  deadlineAt: string;
};

export type RootGrant = GrantRequest & {
  runId: Id;
  projectId: Id;
  policyVersion: string;
};

export type EconomicPreferences = {
  mode: "balanced" | "quality" | "speed" | "cost";
  taskValueMicroUSD?: MicroUSD;
  timeCostMicroUSDPerMinute?: MicroUSD;
  minimumQuality?: number;
  rubricVersion?: string;
};

export type RunSpec = {
  projectId: Id;
  objective: string;
  workspaceSnapshotId: Id;
  requestedGrant: GrantRequest;
  budget: MicroUSD;
  economics?: EconomicPreferences;
  /** Omitted → the deployment's default starting model. Never limits later model choice. */
  initialModel?: ModelPrefs;
};

/** Trusted evidence (DESIGN v1.2 §3.3). Missing evidence means "unknown", never zero. */
export type CapabilityEvidence = {
  taskFamily: string;
  metric: string;
  value: number;
  sampleCount: number;
  benchmarkVersion: string;
  observedAt: string;
  source: "benchmark" | "verified_run";
};

export type ModelDescriptor = {
  id: string;
  provider: string;
  efforts: Effort[];
  maxContextTokens: number;
  maxOutputTokens: number;
  toolsSupported: boolean;
  priceVersion: string;
  capabilityEvidence?: CapabilityEvidence[];
  latencyP50Ms?: number;
};

/** Catalog entry = descriptor + integer price (microUSD per million tokens). */
export type CatalogModel = ModelDescriptor & {
  inputMicroUsdPerMTok: number;
  outputMicroUsdPerMTok: number;
};

export type ToolSpec = { name: string; inputSchema: Json };

export type TurnInput = {
  attemptId: Id;
  model: ModelPrefs;
  messages: readonly Json[];
  tools: readonly ToolSpec[];
  inputTokensUpperBound: number;
  priceVersion: string;
};

export type PriceQuote = { maxCharge: MicroUSD; priceVersion: string };

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  billedReasoningTokens?: number;
  providerRequestId?: string;
  priceVersion: string;
};

export type ToolCall = { providerCallId: string; name: string; args: unknown };

export type ModelTurn = {
  visibleText: string;
  toolCalls: ToolCall[];
  stop: "complete" | "tool_calls" | "length" | "provider_error";
  usage: Usage | null;
};

/** Result of asking the provider what happened to an attempt after a crash or broken stream. */
export type Reconciliation =
  | { kind: "charged"; usage: Usage }
  | { kind: "not_received" }
  | { kind: "unknown" };

export interface ModelGateway {
  listAuthorized(grant: GrantRequest): Promise<ModelDescriptor[]>;
  quote(input: TurnInput): Promise<PriceQuote>;
  turn(input: TurnInput, signal: AbortSignal): Promise<ModelTurn>;
  /** M0 extension of §3: look up an attempt by its immutable id (§10 recovery table). */
  reconcile(attemptId: Id): Promise<Reconciliation>;
}

export type SpawnInput = {
  objective: string;
  grant: GrantRequest;
  budget: MicroUSD;
  model: ModelPrefs;
  context?: { messageIds?: Id[]; artifactIds?: Id[] };
};

export type WaitInput = {
  condition:
    | { kind: "children"; childIds: Id[]; mode: "any" | "all" }
    | { kind: "mail"; afterSeq: number };
  timeoutMs: number;
};

export type WaitResult =
  | { kind: "children"; children: { id: Id; status: Status }[] }
  | { kind: "mail"; throughSeq: number }
  | { kind: "timeout" };

export type ErrorCode =
  | "INVALID_ARGUMENT" | "DENIED" | "BUDGET_EXHAUSTED"
  | "UNSUPPORTED" | "CONFLICT" | "QUOTA_EXCEEDED"
  | "UNAVAILABLE" | "CANCELLED";

export type SyscallError = { code: ErrorCode; message: string; retryable: boolean };
export type Result<T> = { ok: true; value: T } | { ok: false; error: SyscallError };

/** Deployment policy: the third source of authority besides the root grant and parent grants (§7.1). */
export type DeploymentPolicy = {
  version: string;
  modelIds: string[];
  /** Starting model when RunSpec.initialModel is omitted (v1.2 §3). */
  defaultInitialModel?: ModelPrefs;
  toolIds: string[];
  maxDepth: number;
  maxAgents: number;
  slots: number;
  maxTurnsPerAgent: number;
  maxModelTurnsPerRun: number;
  maxCallsPerTurn: number;
  maxModelSwitchesPerAgent: number;
  maxMailBodyBytes: number;
  maxMailboxMessages: number;
  maxWaitMs: number;
  /** What to do with a model attempt whose charge cannot be determined after a crash. */
  uncertainCharge: "hold" | "upper_bound";
};

export const TERMINAL: readonly Status[] = ["succeeded", "failed", "cancelled"];
export function isTerminal(s: string): s is TerminalStatus {
  return s === "succeeded" || s === "failed" || s === "cancelled";
}
