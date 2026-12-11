// One competing process: try to allocate `amount` from parent to child.
import { Store } from "../../src/store/db.ts";
import { allocate } from "../../src/ledger/ledger.ts";
import { KernelError } from "../../src/protocol/errors.ts";

const [path, parent, child, amount, start] = process.argv.slice(2);
const s = new Store(path!);
while (Date.now() < Number(start)) { /* line up with the other workers */ }
try {
  s.tx(() => allocate(s, parent!, child!, Number(amount), `alloc:${child}`));
  process.stdout.write("ok");
} catch (e) {
  process.stdout.write(e instanceof KernelError ? e.code : `error ${(e as Error).message}`);
}
