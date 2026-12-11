import { join } from "node:path";
import { Store } from "../../src/store/db.ts";
import { Kernel, type RunConfig } from "../../src/kernel/kernel.ts";
import {
  Goals, addAuthority, contractHash, keygen, newAuthorizationId, signDocument,
  type GoalAuthorization, type GoalContract, type GoalEvaluation,
} from "../../src/goal/goal.ts";
import type { GrantRequest } from "../../src/protocol/types.ts";
import { GRANT_ROOT, OBJ, e2eConfig } from "../fixtures/e2e.ts";
import { tmp } from "./cli.ts";

export const FAR = "2099-01-01T00:00:00Z";

export function reachContract(id = "goal-fixture", objective = OBJ.root): GoalContract {
  return {
    id, objective, modes: ["reach"],
    metrics: [
      { name: "quality", direction: "max", unit: "points/100", threshold: 85, rubricVersion: "rubric-v1" },
      { name: "cost_per_game", direction: "min", unit: "USD", threshold: 1, rubricVersion: "rubric-v1" },
      { name: "games_per_hour", direction: "max", unit: "games/h", rubricVersion: "rubric-v1" },
    ],
    stopConditions: ["independent evaluation meets every threshold", "authorised deadline", "authorised budget"],
  };
}

export function evolveContract(id = "goal-evolve", objective = OBJ.root): GoalContract {
  return { ...reachContract(id, objective), modes: ["evolve", "bootstrap"] };
}

export function world(path?: string) {
  const dir = tmp("ak-goal-");
  const store = new Store(path ?? join(dir, "ak.db"));
  const kernel = new Kernel(store);
  const goals = new Goals(kernel);
  const owner = keygen();
  const evaluator = keygen();
  addAuthority(store, owner.publicKeyPem, "goal");
  addAuthority(store, evaluator.publicKeyPem, "evaluator");
  return { dir, store, kernel, goals, owner, evaluator };
}

export function auth(
  key: { privateKeyPem: string }, c: GoalContract, revision: number,
  o: Partial<Omit<GoalAuthorization, "grant">> & { grant?: GrantRequest } = {},
) {
  const payload: GoalAuthorization = {
    kind: "goal-authorization", authorizationId: newAuthorizationId(), goalId: c.id, revision,
    contractSha256: contractHash(c), budget: "5000000", deadlineAt: FAR, grant: GRANT_ROOT,
    issuedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"), ...o,
  };
  return signDocument(payload, key.privateKeyPem);
}

export function evaluation(
  key: { privateKeyPem: string } | null, goalId: string, revision: number,
  metrics: Record<string, number>, o: { rubricVersion?: string; evaluationId?: string } = {},
) {
  const payload: GoalEvaluation = {
    kind: "goal-evaluation", evaluationId: o.evaluationId ?? newAuthorizationId().replace("auth", "eval"), goalId, revision,
    metrics: Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, { value: v, rubricVersion: o.rubricVersion ?? "rubric-v1" }])),
    evidence: { suite: "fixture-hidden-v0", tasks: 3 }, evaluatedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  };
  return key ? signDocument(payload, key.privateKeyPem) : payload;
}

/** Main §11.1 tree (Root → A → B) — the goal's objective replaces run.objective, so it must equal OBJ.root. */
export function goalRunConfig(): RunConfig {
  return e2eConfig("main");
}
