import type { Store } from "../store/db.ts";
import type {
  CatalogModel, DeploymentPolicy, GrantRequest, ModelGateway, Status,
} from "../protocol/types.ts";
import { fail } from "../protocol/errors.ts";
import { effective } from "./permissions.ts";
import type { DockerSandbox } from "../execution/sandbox.ts";

/** Everything a kernel component needs for one run. Single process, single writer. */
export type Ctx = {
  s: Store;
  runId: string;
  policy: DeploymentPolicy;
  catalog: CatalogModel[];
  gateway: ModelGateway;
  now: () => number;
  /** In-flight model requests by agent id, aborted on cancel. */
  aborts: Map<string, AbortController>;
  fault: (point: string, agent: AgentRow) => void;
  /** Isolation backend; null means every sandboxed tool fails closed. */
  sandbox: DockerSandbox | null;
  /** Host directory under which agent workspaces live. */
  wsRoot: string;
};

export type AgentRow = {
  id: string;
  run_id: string;
  parent_id: string | null;
  objective: string;
  status: Status;
  desired_terminal: "succeeded" | "failed" | "cancelled" | null;
  terminal_reason: string | null;
  depth: number;
  grant_id: string;
  account_id: string;
  context_id: string;
  mailbox_id: string;
  model_id: string;
  effort: string;
  max_output_tokens: number;
  state_version: number;
  fence: number;
  lease_fence: number | null;
  turn_seq: number;
  no_progress: number;
  model_switches: number;
  mail_seq: number;
  mail_cursor: number;
  exit_summary: string | null;
  exit_artifacts: string | null;
  created_seq: number;
};

export type SyscallRow = {
  id: string;
  run_id: string;
  agent_id: string;
  turn_seq: number;
  tool_index: number;
  call_id: string;
  name: string;
  args_json: string;
  args_hash: string;
  state: "pending" | "waiting" | "done";
  result_json: string | null;
};

export type Lease = { agentId: string; fence: number; signal: AbortSignal; queueMs: number };

export function getAgent(s: Store, id: string): AgentRow {
  const a = s.get<AgentRow>("SELECT * FROM agents WHERE id = ?", id);
  if (!a) fail("INVALID_ARGUMENT", "unknown agent");
  return a;
}

export function findAgent(s: Store, runId: string, id: string): AgentRow | undefined {
  return s.get<AgentRow>("SELECT * FROM agents WHERE id = ? AND run_id = ?", id, runId);
}

export function grantOf(s: Store, agent: AgentRow): GrantRequest {
  const g = s.get<{ grant_json: string }>("SELECT grant_json FROM grants WHERE id = ?", agent.grant_id);
  if (!g) fail("UNAVAILABLE", "grant missing");
  return JSON.parse(g.grant_json) as GrantRequest;
}

export function effectiveGrant(ctx: Ctx, agent: AgentRow): GrantRequest {
  return effective(grantOf(ctx.s, agent), ctx.policy);
}

export function childrenOf(s: Store, agentId: string): AgentRow[] {
  return s.all<AgentRow>("SELECT * FROM agents WHERE parent_id = ? ORDER BY created_seq", agentId);
}
