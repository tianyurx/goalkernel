// A deliberately small JSON Schema subset. One definition serves two purposes:
// the tool description handed to the model, and strict validation of what comes
// back (unknown fields rejected, sizes and nesting bounded) — §3, §7.2.
import { createHash } from "node:crypto";
import type { Json } from "./types.ts";

export type Schema = {
  type?: "object" | "string" | "integer" | "number" | "boolean" | "array";
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: false;
  enum?: readonly (string | number | boolean)[];
  items?: Schema;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  maxItems?: number;
  oneOf?: Schema[];
};

export const LIMITS = {
  maxArgsBytes: 256 * 1024,
  maxDepth: 24,
};

export function validate(schema: Schema, value: unknown, path = "$"): string[] {
  const errs: string[] = [];
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((s) => validate(s, value, path).length === 0);
    if (matches.length !== 1) errs.push(`${path}: must match exactly one allowed shape`);
    return errs;
  }
  if (schema.enum && !schema.enum.includes(value as never)) {
    errs.push(`${path}: must be one of ${schema.enum.join(", ")}`);
    return errs;
  }
  switch (schema.type) {
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        errs.push(`${path}: must be an object`);
        break;
      }
      const obj = value as Record<string, unknown>;
      for (const req of schema.required ?? []) {
        if (!(req in obj)) errs.push(`${path}.${req}: required`);
      }
      for (const [k, v] of Object.entries(obj)) {
        const sub = schema.properties?.[k];
        if (!sub) {
          if (schema.additionalProperties === false) errs.push(`${path}.${k}: unknown field`);
          continue;
        }
        errs.push(...validate(sub, v, `${path}.${k}`));
      }
      break;
    }
    case "array": {
      if (!Array.isArray(value)) { errs.push(`${path}: must be an array`); break; }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) errs.push(`${path}: too many items`);
      if (schema.items) value.forEach((v, i) => errs.push(...validate(schema.items!, v, `${path}[${i}]`)));
      break;
    }
    case "string": {
      if (typeof value !== "string") { errs.push(`${path}: must be a string`); break; }
      if (!value.isWellFormed()) errs.push(`${path}: invalid Unicode`);
      if (schema.minLength !== undefined && value.length < schema.minLength) errs.push(`${path}: too short`);
      if (schema.maxLength !== undefined && value.length > schema.maxLength) errs.push(`${path}: too long`);
      if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) errs.push(`${path}: bad format`);
      break;
    }
    case "integer": {
      if (typeof value !== "number" || !Number.isSafeInteger(value)) { errs.push(`${path}: must be an integer`); break; }
      if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${path}: below minimum`);
      if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${path}: above maximum`);
      break;
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) { errs.push(`${path}: must be a finite number`); break; }
      if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${path}: below minimum`);
      if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${path}: above maximum`);
      break;
    }
    case "boolean":
      if (typeof value !== "boolean") errs.push(`${path}: must be a boolean`);
      break;
    default:
      break;
  }
  return errs;
}

/** Size, depth and Unicode limits applied before schema validation and before persistence. */
export function checkJsonBounds(value: unknown): string | null {
  let text: string;
  try {
    text = JSON.stringify(value) ?? "null";
  } catch {
    return "value is not JSON-serialisable";
  }
  if (Buffer.byteLength(text) > LIMITS.maxArgsBytes) return "value too large";
  const depth = (v: unknown, d: number): number => {
    if (d > LIMITS.maxDepth) return d;
    if (Array.isArray(v)) return Math.max(d, ...v.map((x) => depth(x, d + 1)));
    if (v && typeof v === "object") return Math.max(d, ...Object.values(v).map((x) => depth(x, d + 1)));
    return d;
  };
  if (depth(value, 0) > LIMITS.maxDepth) return "value nested too deeply";
  return null;
}

/** Canonical JSON: sorted keys, no whitespace. Used for argument hashes and request ids. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function sha256(text: string | Uint8Array): string {
  return createHash("sha256").update(text).digest("hex");
}

export function toJsonSchema(s: Schema): Json {
  return JSON.parse(JSON.stringify(s)) as Json;
}

// ---------------------------------------------------------------- schemas

const id: Schema = { type: "string", minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9_:.\\-]+$" };
const micro: Schema = { type: "string", pattern: "^(0|[1-9][0-9]{0,15})$", description: "microUSD as a decimal string" };
const effort: Schema = { type: "string", enum: ["none", "low", "medium", "high"] };

export const modelPrefsSchema: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["modelId", "effort", "maxOutputTokens"],
  properties: {
    modelId: id,
    effort,
    maxOutputTokens: { type: "integer", minimum: 1, maximum: 1_000_000 },
  },
};

export const grantSchema: Schema = {
  type: "object",
  additionalProperties: false,
  required: [
    "toolIds", "modelIds", "workspace", "memory", "mayDraftSkill", "maySpawn", "maxEffort",
    "maxDepthRemaining", "maxDirectChildren", "maxOutputTokens", "deadlineAt",
  ],
  properties: {
    toolIds: { type: "array", maxItems: 64, items: id },
    modelIds: { type: "array", maxItems: 64, items: id },
    workspace: {
      type: "array",
      maxItems: 32,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["scopeId", "access"],
        properties: { scopeId: id, access: { type: "string", enum: ["read", "write"] } },
      },
    },
    memory: { type: "string", enum: ["none", "read", "write"] },
    mayDraftSkill: { type: "boolean" },
    maySpawn: { type: "boolean" },
    maxEffort: effort,
    maxDepthRemaining: { type: "integer", minimum: 0, maximum: 16 },
    maxDirectChildren: { type: "integer", minimum: 0, maximum: 64 },
    maxOutputTokens: { type: "integer", minimum: 1, maximum: 1_000_000 },
    deadlineAt: {
      type: "string",
      pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,9})?Z$",
      description: "RFC 3339 UTC",
    },
  },
};

export const economicsSchema: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["mode"],
  properties: {
    mode: { type: "string", enum: ["balanced", "quality", "speed", "cost"] },
    taskValueMicroUSD: micro,
    timeCostMicroUSDPerMinute: micro,
    minimumQuality: { type: "number", minimum: 0, maximum: 1, description: "bound to rubricVersion; never replaces hard acceptance" },
    rubricVersion: { type: "string", maxLength: 128 },
  },
};

const idList: Schema = { type: "array", maxItems: 32, items: id };
const empty: Schema = { type: "object", additionalProperties: false, properties: {} };

export const SYSCALL_SCHEMAS: Record<string, Schema> = {
  list_models: { ...empty, description: "List models this agent may use, with price summary." },
  set_model: {
    type: "object",
    additionalProperties: false,
    required: ["modelId"],
    description: "Atomically set the model (and optionally effort / output cap) for the next turn.",
    properties: { modelId: id, effort, maxOutputTokens: { type: "integer", minimum: 1, maximum: 1_000_000 } },
  },
  set_effort: {
    type: "object", additionalProperties: false, required: ["effort"], properties: { effort },
    description: "Change reasoning effort for the next turn.",
  },
  budget_status: { ...empty, description: "Balance, reservations, spend and direct children summary." },
  estimate_cost: {
    type: "object",
    additionalProperties: false,
    required: ["modelId", "effort", "inputTokens", "outputTokens"],
    description: "Scenario cost from the versioned price list. Not a promise and not a reservation.",
    properties: {
      modelId: id, effort,
      inputTokens: { type: "integer", minimum: 0, maximum: 100_000_000 },
      outputTokens: { type: "integer", minimum: 0, maximum: 100_000_000 },
      reasoningTokens: { type: "integer", minimum: 0, maximum: 100_000_000 },
      attempts: { type: "integer", minimum: 1, maximum: 100 },
    },
  },
  query_metrics: {
    type: "object", additionalProperties: false, required: ["scope"],
    properties: { scope: { type: "string", enum: ["self", "subtree"] } },
    description: "Actual spend, tokens, time and progress rebuilt from the ledger and events.",
  },
  spawn: {
    type: "object",
    additionalProperties: false,
    required: ["objective", "grant", "budget", "model"],
    description: "Create a child agent with a subset of your grant and a budget carved from your balance.",
    properties: {
      objective: { type: "string", minLength: 1, maxLength: 8000 },
      grant: grantSchema,
      budget: micro,
      model: modelPrefsSchema,
      context: {
        type: "object",
        additionalProperties: false,
        properties: { messageIds: idList, artifactIds: idList },
      },
    },
  },
  allocate: {
    type: "object", additionalProperties: false, required: ["childId", "amount"],
    properties: { childId: id, amount: micro },
    description: "Add budget to a direct, non-terminal child.",
  },
  send: {
    type: "object",
    additionalProperties: false,
    required: ["to", "body"],
    description: "Send a message to your parent (to: \"parent\" or its id) or a direct child.",
    properties: { to: id, body: { type: "string", maxLength: 65536 }, artifacts: idList },
  },
  recv: {
    type: "object",
    additionalProperties: false,
    required: ["limit"],
    description: "Read mailbox messages after a sequence number (default: your read cursor).",
    properties: { afterSeq: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 100 } },
  },
  wait: {
    type: "object",
    additionalProperties: false,
    required: ["condition", "timeoutMs"],
    description: "Block until direct children finish or new mail arrives. Must be the last call in a turn.",
    properties: {
      condition: {
        oneOf: [
          {
            type: "object", additionalProperties: false, required: ["kind", "childIds", "mode"],
            properties: {
              kind: { type: "string", enum: ["children"] },
              childIds: { ...idList, maxItems: 64 },
              mode: { type: "string", enum: ["any", "all"] },
            },
          },
          {
            type: "object", additionalProperties: false, required: ["kind", "afterSeq"],
            properties: { kind: { type: "string", enum: ["mail"] }, afterSeq: { type: "integer", minimum: 0 } },
          },
        ],
      },
      timeoutMs: { type: "integer", minimum: 0 },
    },
  },
  kill: {
    type: "object", additionalProperties: false, required: ["childId", "reason"],
    properties: { childId: id, reason: { type: "string", maxLength: 2000 } },
    description: "Cancel a direct child and its subtree.",
  },
  remember: {
    type: "object", additionalProperties: false, required: ["scope", "kind", "text"],
    properties: {
      scope: { type: "string", maxLength: 64 }, kind: { type: "string", maxLength: 64 },
      text: { type: "string", maxLength: 16384 }, evidence: idList, ttlSeconds: { type: "integer", minimum: 1 },
    },
  },
  recall: {
    type: "object", additionalProperties: false, required: ["query", "scope", "limit"],
    properties: { query: { type: "string", maxLength: 2000 }, scope: { type: "string", maxLength: 64 }, limit: { type: "integer", minimum: 1, maximum: 50 } },
  },
  forget: {
    type: "object", additionalProperties: false, required: ["memoryId", "expectedVersion"],
    properties: { memoryId: id, expectedVersion: { type: "integer", minimum: 0 } },
  },
  create_skill: {
    type: "object", additionalProperties: false, required: ["name", "bodyMarkdown"],
    properties: { name: { type: "string", maxLength: 128 }, bodyMarkdown: { type: "string", maxLength: 65536 }, evidence: idList, baseVersion: { type: "integer", minimum: 0 } },
  },
  load_skill: {
    type: "object", additionalProperties: false, required: ["skillId", "version"],
    properties: { skillId: id, version: { type: "integer", minimum: 0 } },
  },
  execute: {
    type: "object", additionalProperties: false, required: ["toolId", "input"],
    description: "Run a registered tool within your grant.",
    properties: { toolId: id, input: { type: "object" } },
  },
  exit: {
    type: "object", additionalProperties: false, required: ["summary"],
    description: "Finish this agent with a result. Must be the last call in a turn.",
    properties: { summary: { type: "string", maxLength: 65536 }, artifacts: idList },
  },
};

/** Implemented now (M0 core + the offline M1 economics calls); the rest answer UNSUPPORTED. */
export const M0_SYSCALLS = new Set([
  "estimate_cost", "query_metrics", "list_models", "set_model", "set_effort", "budget_status", "spawn", "allocate",
  "send", "recv", "wait", "kill", "execute", "exit",
]);
