# Load test (k6)

Simulates a class period the way the student page talks to the server:
login → exam list → start → load paper → answers with autosave and heartbeats →
submit (graded by the server) → results. Two teacher sessions poll the monitor
screen meanwhile.

**Staging only.** The scripts create hundreds of fake accounts
(`lt00001`…, `@loadtest.invalid`) and never use real student data. They refuse
to run unless `LOADTEST_CONFIRM_HOST` equals the host of `APP_URL`, and always
refuse hosts listed in `production-hosts.txt`.

## Files

| File | Purpose |
| --- | --- |
| `seed.mjs accounts` | Admin, teacher, subject, classrooms and N students, through the app's own API |
| `seed.mjs exam` | A fresh approved 40-question multiple-choice exam, open now (one per run) |
| `seed.mjs finish` | Close the exam and release results |
| `exam.js` | k6 scenario (`PHASE=exam` or `PHASE=results`) |
| `verify.mjs N` | Data integrity: every saved answer equals what was sent, scores match the key, one attempt per student |
| `db-sampler.mjs` | Connections, active statements, lock waits every 5 s |
| `run-level.sh N` | All of the above for one level |

## Running

```bash
export APP_URL=https://<staging>.vercel.app
export LOADTEST_CONFIRM_HOST=<staging>.vercel.app
export SUPABASE_URL=https://<staging-ref>.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=...        # staging project only
export DATABASE_URL=postgresql://...        # or SUPABASE_PROJECT_REF + SUPABASE_ACCESS_TOKEN

node loadtest/seed.mjs accounts             # once, 600 students
for n in 50 100 300 500 600; do loadtest/run-level.sh $n; done
```

Results are written to `loadtest/results/` (not committed): `exam-N.json`,
`results-N.json`, `db-N.jsonl`, `verify-N.json`.

## What a level must show to pass

- HTTP error rate below 1 %
- every student finishes (`flow_failed` = 0) and no save is refused
- autosave/heartbeat p95 below 1 s and p99 below 3 s; submit, paper and result p95 below 2 s; login p95 below 3 s
- integrity check OK: no lost or wrong answer, no wrong score, no duplicate attempt
- database connections stay below the limit and nothing waits on locks for long

## Reading the numbers

- By default the 40 answers are spread over 5 minutes (`EXAM_SECONDS=300`),
  so each student saves about every 6 seconds. A real 60-minute exam saves far
  less often (a heartbeat every 20 s plus the occasional answer), so this is
  harsher than a real class period on the save path. Use `EXAM_SECONDS=1200`
  for a closer-to-real pace.
- All simulated students come from one address. Supabase Auth limits sign-ins
  per address, and on Vercel every sign-in reaches Auth from Vercel's own
  addresses anyway, so the Auth sign-in rate limit of the project has to be
  raised before a whole school signs in within a minute (see
  `docs/06-operations.md`).
- With Turnstile switched on in Supabase Auth, k6 can only sign in when the
  staging project uses Cloudflare's always-pass test keys. Never switch the
  captcha off on production to make a test pass.
- CPU and memory of the database are read from the Supabase dashboard
  (Reports → Database) or the project's metrics endpoint for the time window of
  each level.
