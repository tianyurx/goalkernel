// Operator commands for goal contracts (DESIGN §25) and signing authorities.
// These are the trusted entry: agents have no syscall that reaches them.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { KernelError } from "../protocol/errors.ts";
import type { Kernel, RunConfig } from "../kernel/kernel.ts";
import { Goals, addAuthority, contractHash, keygen, revokeAuthority, signDocument, type GoalContract } from "../goal/goal.ts";

export const GOAL_USAGE = `
  goalkernel authority keygen --out DIR                       (writes DIR/key.pem 0600 + DIR/key.pub.pem)
  goalkernel authority add --role goal|evaluator --public-key FILE [--db PATH]
  goalkernel authority revoke --key-id ID [--db PATH]
  goalkernel authority sign --key FILE --payload FILE         (prints a signed document)
  goalkernel goal hash --contract FILE                        (sha256 an authorization must name)
  goalkernel goal propose --contract FILE [--db PATH]
  goalkernel goal authorize --contract FILE --auth FILE --expected-revision N [--db PATH]
  goalkernel goal status|history --goal ID [--db PATH]
  goalkernel goal pause|resume|stop --goal ID [--db PATH]
  goalkernel goal run --goal ID --config FILE --budget MICRO_USD [--slots N] [--db PATH]
  goalkernel goal evaluate --goal ID --evaluation FILE [--db PATH]`;

const readJson = (p: string): unknown => JSON.parse(readFileSync(p, "utf8"));

export async function goalCommand(kernelFor: () => Kernel, cmd: string, argv: string[]): Promise<{ value: unknown; code: number }> {
  const [sub, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      db: { type: "string" }, json: { type: "boolean" }, out: { type: "string" }, role: { type: "string" },
      "public-key": { type: "string" }, "key-id": { type: "string" }, key: { type: "string" }, payload: { type: "string" },
      contract: { type: "string" }, auth: { type: "string" }, "expected-revision": { type: "string" }, goal: { type: "string" },
      config: { type: "string" }, budget: { type: "string" }, slots: { type: "string" }, evaluation: { type: "string" },
    },
    strict: true,
  });
  const need = (v: string | undefined, name: string): string => {
    if (!v) throw new KernelError("INVALID_ARGUMENT", `${name} is required`);
    return v;
  };

  if (cmd === "authority") {
    switch (sub) {
      case "keygen": {
        const dir = need(values.out, "--out");
        mkdirSync(dir, { recursive: true });
        const k = keygen();
        writeFileSync(join(dir, "key.pem"), k.privateKeyPem, { mode: 0o600 });
        chmodSync(join(dir, "key.pem"), 0o600);
        writeFileSync(join(dir, "key.pub.pem"), k.publicKeyPem);
        return { value: { keyId: k.keyId, publicKey: join(dir, "key.pub.pem") }, code: 0 };
      }
      case "add": {
        const role = need(values.role, "--role");
        if (role !== "goal" && role !== "evaluator") throw new KernelError("INVALID_ARGUMENT", "--role must be goal or evaluator");
        const keyId = addAuthority(kernelFor().store, readFileSync(need(values["public-key"], "--public-key"), "utf8"), role);
        return { value: { keyId, role }, code: 0 };
      }
      case "revoke":
        revokeAuthority(kernelFor().store, need(values["key-id"], "--key-id"));
        return { value: { revoked: values["key-id"] }, code: 0 };
      case "sign":
        return { value: signDocument(readJson(need(values.payload, "--payload")), readFileSync(need(values.key, "--key"), "utf8")), code: 0 };
    }
    throw new KernelError("INVALID_ARGUMENT", `unknown authority command ${sub}`);
  }

  if (sub === "hash") return { value: { contractSha256: contractHash(readJson(need(values.contract, "--contract")) as GoalContract) }, code: 0 };
  const goals = new Goals(kernelFor());
  const goalId = () => need(values.goal, "--goal");
  switch (sub) {
    case "propose":
      return { value: goals.propose(readJson(need(values.contract, "--contract"))), code: 0 };
    case "authorize": {
      const exp = Number(need(values["expected-revision"], "--expected-revision"));
      if (!Number.isInteger(exp) || exp < 0) throw new KernelError("INVALID_ARGUMENT", "--expected-revision must be an integer >= 0");
      return { value: goals.authorize(readJson(need(values.contract, "--contract")), readJson(need(values.auth, "--auth")), exp), code: 0 };
    }
    case "status":
      return { value: await goals.refresh(goalId()), code: 0 };
    case "history":
      return { value: goals.history(goalId()), code: 0 };
    case "pause":
      return { value: await goals.pause(goalId()), code: 0 };
    case "stop":
      return { value: await goals.stop(goalId()), code: 0 };
    case "resume": {
      const g = await goals.resume(goalId());
      if (g.status === "active") {
        for (const r of g.runs) if (r.status !== "completed") await goals.kernel.resume(r.runId);
      }
      return { value: goals.view(goalId()), code: g.status === "active" ? 0 : 3 };
    }
    case "run": {
      const path = need(values.config, "--config");
      const cfg = readJson(path) as RunConfig;
      const fix = (g: { requestLog?: string } | undefined) => { if (g?.requestLog && !isAbsolute(g.requestLog)) g.requestLog = resolve(dirname(path), g.requestLog); };
      if (cfg.gateway?.kind === "router") { fix(cfg.gateway.ollama); fix(cfg.gateway.anthropic); fix(cfg.gateway.claudeCode); } else fix(cfg.gateway as { requestLog?: string });
      for (const w of cfg.workspaces ?? []) if (!isAbsolute(w.source)) w.source = resolve(dirname(path), w.source);
      const runId = goals.startRun(goalId(), cfg, need(values.budget, "--budget"));
      process.stderr.write(JSON.stringify({ event: "run_created", runId, goalId: values.goal }) + "\n");
      const slots = values.slots ? Number(values.slots) : undefined;
      const sum = await goals.kernel.drive(runId, slots ? { slots } : {});
      return { value: { run: sum, goal: goals.view(goalId()) }, code: sum.outcome === "completed" ? 0 : 3 };
    }
    case "evaluate":
      return { value: await goals.evaluate(goalId(), readJson(need(values.evaluation, "--evaluation"))), code: 0 };
  }
  throw new KernelError("INVALID_ARGUMENT", `unknown goal command ${sub}`);
}
