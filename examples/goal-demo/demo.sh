#!/usr/bin/env bash
# Signed goal contract end to end (DESIGN §25), with a real independent evaluator.
# Needs Docker and `npm run bench:setup` once. No model is called; spend is $0.
#   AI-proposed draft -> owner-signed authorisation -> evaluator scores a game in the
#   sealed browser container -> evaluator-signed result -> goal state.
# A broken game (a mutant with one realistic defect) leaves the goal active;
# the reference game completes it. Demo keys live in a temp dir.
set -euo pipefail
cd "$(dirname "$0")/../.."
GK="node --disable-warning=ExperimentalWarning bin/goalkernel.mjs"
TASK=benchmark/minigames/tasks/lantern-haul
D=$(mktemp -d -t gk-goal-); DB="$D/gk.db"
echo "work dir: $D"
RUBRIC=minigame-harness-v1.1
cat > "$D/contract.json" <<JSON
{"id":"lantern-haul-reach","objective":"Deliver Lantern Haul so that it passes the independent browser verifier on both engines.",
 "modes":["reach"],
 "metrics":[
  {"name":"acceptance_case_rate","direction":"max","unit":"ratio","threshold":1,"rubricVersion":"$RUBRIC"},
  {"name":"qualified_game_rate","direction":"max","unit":"ratio","threshold":1,"rubricVersion":"$RUBRIC"}],
 "stopConditions":["the game passes the verifier","authorised deadline"]}
JSON
$GK authority keygen --out "$D/owner" >/dev/null; $GK authority keygen --out "$D/evaluator" >/dev/null
$GK authority add --role goal --public-key "$D/owner/key.pub.pem" --db "$DB" >/dev/null
$GK authority add --role evaluator --public-key "$D/evaluator/key.pub.pem" --db "$DB" >/dev/null
$GK goal propose --contract "$D/contract.json" --db "$DB" | node -e 'const g=JSON.parse(require("fs").readFileSync(0));console.log("proposed:  ",g.status,"rev",g.revision)'
HASH=$($GK goal hash --contract "$D/contract.json" | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).contractSha256)')
node -e '
const [hash, out] = process.argv.slice(1);
const g = {toolIds:["artifact.put"],modelIds:["fixture:standard"],workspace:[],memory:"none",mayDraftSkill:false,maySpawn:false,maxEffort:"low",maxDepthRemaining:0,maxDirectChildren:0,maxOutputTokens:4000,deadlineAt:"2099-01-01T00:00:00Z"};
require("fs").writeFileSync(out, JSON.stringify({kind:"goal-authorization",authorizationId:"auth-demo-1",goalId:"lantern-haul-reach",revision:1,contractSha256:hash,budget:"1000000",deadlineAt:"2099-01-01T00:00:00Z",grant:g,issuedAt:new Date().toISOString().replace(/\.\d+Z$/,"Z")}));' "$HASH" "$D/auth.payload.json"
$GK authority sign --key "$D/owner/key.pem" --payload "$D/auth.payload.json" > "$D/auth.json"
$GK goal authorize --contract "$D/contract.json" --auth "$D/auth.json" --expected-revision 0 --db "$DB" | node -e 'const g=JSON.parse(require("fs").readFileSync(0));console.log("authorised:",g.status,"rev",g.revision,"budget",g.budget)'
for cand in mutants/undo-counts-as-move reference; do
  name=$(basename "$cand")
  node benchmark/minigames/evaluate.mjs --task "$TASK" --candidate "$TASK/$cand.html" --goal lantern-haul-reach --revision 1 > "$D/$name.eval.json"
  $GK authority sign --key "$D/evaluator/key.pem" --payload "$D/$name.eval.json" > "$D/$name.eval.signed.json"
  $GK goal evaluate --goal lantern-haul-reach --evaluation "$D/$name.eval.signed.json" --db "$DB" \
    | NAME=$name node -e 'const g=JSON.parse(require("fs").readFileSync(0));const e=g.evaluations.at(-1);console.log(`${process.env.NAME.padEnd(20)} trusted=${e.trusted} passed=${e.passed} metrics=${JSON.stringify(e.verdict.metrics.map(m=>[m.name,Number(m.value.toFixed(3)),m.met]))} -> goal ${g.status}`)'
done
$GK goal history --goal lantern-haul-reach --db "$DB" | node -e 'console.log("events:", JSON.parse(require("fs").readFileSync(0)).events.map(e=>e.kind).join(" -> "))'
