#!/usr/bin/env bash
# Quickstart (about 1 minute, no Docker, no API key, $0).
# A deterministic fixture model drives a real kernel run:
#   Root delegates to A, A delegates to B, B delivers an artifact, results flow
#   back up, and every cent is booked in the hierarchical ledger.
# Afterwards `npm run console` shows the same tree in the browser.
set -euo pipefail
cd "$(dirname "$0")/../.."
GK="node --disable-warning=ExperimentalWarning bin/goalkernel.mjs"
EXP=.goalkernel/experiments/quickstart
rm -rf "$EXP"; mkdir -p "$EXP"
DB="$EXP/runs.db"

echo "== 1. Recursive run: Root -> A -> B (fixture model, 1 execution slot, budget 20 USD of fixture money)"
RUN=$($GK run --config tests/fixtures/fixture-run.json --slots 1 --db "$DB" | tee /dev/stderr | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=s.match(/run_[0-9a-f]{20}/);console.log(m?m[0]:"")})')

echo
echo "== 2. Ledger per agent (fixture USD). Conservation is enforced by database constraints."
$GK inspect --run "$RUN" --view ledger --db "$DB" | node -e '
const l=JSON.parse(require("fs").readFileSync(0,"utf8")); const u=(m)=>(Number(m)/1e6).toFixed(2);
console.log("  run budget", u(l.budget), "| root available", u(l.rootAvailable), "| tree spend", u(l.treeSpend), "| invariant violations", l.invariantViolations.length);
for (const a of l.accounts) console.log("  ", a.agent_id, "funded", u(a.funded), "spent", u(a.spent), "children", u(a.closed_child_spend), a.closed ? "[closed]" : "");'

echo
echo "== 3. Event log: append-only, read by the console and by crash recovery"
$GK inspect --run "$RUN" --view events --db "$DB" | node -e '
const e=JSON.parse(require("fs").readFileSync(0,"utf8")); const k={}; for (const x of e) k[x.kind]=(k[x.kind]??0)+1;
console.log("  ", e.length, "events:", Object.entries(k).map(([a,b])=>a+" x"+b).join(", "));'

echo
echo "Next:"
echo "  npm run console            # open http://127.0.0.1:7311/ and pick 'quickstart'"
echo "  npm run test:recovery      # SIGKILL at every journal boundary, then resume: same balance, no double charge"
echo "  npm run bench:setup        # Docker: verified browser sandbox for the mini-game benchmark"
