// Fault injection for recovery tests (§11 故障注入). GOALKERNEL_FAULT has the
// form  point[@objectivePrefix][#n]  e.g.  after_settle@B:#1
// When the n-th matching boundary is reached the process SIGKILLs itself, so
// nothing after that point (not even finally blocks) runs.
import { writeSync } from "node:fs";
import type { AgentRow } from "./ctx.ts";

export const FAULT_POINTS = [
  "after_reserve", "after_dispatch", "before_settle", "after_settle", "before_syscall", "after_syscall",
] as const;

export function makeFault(spec = process.env.GOALKERNEL_FAULT): (point: string, agent: AgentRow) => void {
  if (!spec) return () => {};
  const m = /^([a-z_]+)(?:@([^#]*))?(?:#(\d+))?$/.exec(spec);
  if (!m) throw new Error(`bad GOALKERNEL_FAULT: ${spec}`);
  const [, point, prefix, nth] = m;
  let remaining = nth ? Number(nth) : 1;
  return (p, agent) => {
    if (p !== point) return;
    if (prefix && !agent.objective.startsWith(prefix)) return;
    if (--remaining > 0) return;
    writeSync(2, `goalkernel: injected fault ${p} at agent ${agent.id}\n`);
    process.kill(process.pid, "SIGKILL");
  };
}
