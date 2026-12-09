#!/usr/bin/env bash
# One load level, start to finish, against the STAGING system in state.json:
#   new exam -> exam phase (k6) -> close and release -> results phase (k6) -> integrity check
#
#   loadtest/run-level.sh 500
#
# Needs: APP_URL, LOADTEST_CONFIRM_HOST, and a way to read the database for the
# sampler and the check (DATABASE_URL, or SUPABASE_PROJECT_REF + SUPABASE_ACCESS_TOKEN).
# Optional: EXAM_SECONDS (300), RAMP_SECONDS (30), K6 (path of the k6 binary).
set -uo pipefail
cd "$(dirname "$0")/.."

VUS="${1:?usage: loadtest/run-level.sh <students>}"
K6="${K6:-k6}"
OUT="loadtest/results"
mkdir -p "$OUT"

node loadtest/seed.mjs exam || exit 1

node loadtest/db-sampler.mjs > "$OUT/db-$VUS.jsonl" &
SAMPLER=$!
trap 'kill $SAMPLER 2>/dev/null' EXIT

"$K6" run --quiet -e PHASE=exam -e VUS="$VUS" -e EXAM_SECONDS="${EXAM_SECONDS:-300}" -e RAMP_SECONDS="${RAMP_SECONDS:-30}" \
  -e OUT="$OUT/exam-$VUS.json" loadtest/exam.js
EXAM_RC=$?

node loadtest/seed.mjs finish || exit 1

"$K6" run --quiet -e PHASE=results -e VUS="$VUS" -e RAMP_SECONDS="${RAMP_SECONDS:-30}" \
  -e OUT="$OUT/results-$VUS.json" loadtest/exam.js
RESULTS_RC=$?

kill $SAMPLER 2>/dev/null
OUT="$OUT/verify-$VUS.json" node loadtest/verify.mjs "$VUS" > /dev/null
VERIFY_RC=$?

node -e '
const fs = require("fs");
const [dir, vus] = process.argv.slice(1);
const rows = fs.readFileSync(`${dir}/db-${vus}.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !r.error);
const max = (k) => Math.max(0, ...rows.map((r) => Number(r[k])));
console.log(`database: samples ${rows.length}, max connections ${max("connections")} of ${rows[0]?.max_connections}, max active ${max("active")}, max waiting on lock ${max("waiting_on_lock")}, longest statement ${max("longest_active_seconds")} s`);
const v = JSON.parse(fs.readFileSync(`${dir}/verify-${vus}.json`, "utf8"));
console.log(`integrity: ${v.ok ? "OK" : "FAILED"} (attempts ${v.attempts_found}/${v.students_expected}, lost or wrong answers ${v.wrong_or_lost_answers}, wrong scores ${v.wrong_scores}, duplicates ${v.duplicate_attempts})`);
' "$OUT" "$VUS"

echo "level $VUS: exam phase rc=$EXAM_RC, results phase rc=$RESULTS_RC, integrity rc=$VERIFY_RC"
[ "$EXAM_RC" = 0 ] && [ "$RESULTS_RC" = 0 ] && [ "$VERIFY_RC" = 0 ]
