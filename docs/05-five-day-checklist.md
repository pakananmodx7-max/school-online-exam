# 05 — Five-Day Development Checklist

Rules for every item:

- A box is ticked only when its test passes in CI. "Written" is not "done".
- Migration first, then function, then test, then API, then UI.
- `main` stays buildable. Each day ends with a green pipeline and a tagged commit.
- Model tag after each item: **[F]** Fable, **[O]** Opus, **[S]** Sonnet, **[H]** Haiku.

Order is by risk: exam integrity and data safety first, reporting polish last.

## Decisions confirmed by the school

- Supabase Pro (Small compute or larger), Vercel Pro, Cloudflare, k6
- Devices: Windows, macOS, Chromebook, iPad. iPhone is not a supported exam device in this release
- Students sign in with student code + personal password; roster import from Excel; password reset by admin
- The timer keeps running while an attempt is locked; an Academic Admin can add time per student
- An Academic Admin can reinstate a suspended attempt, with a mandatory reason and an audit entry
- Saved answers are never deleted by lock, suspension, expiry or reinstatement
- Security events are records, not verdicts: the system never labels a student as having cheated

Still needed from the school: the domain on Cloudflare, the school network's public IP addresses, and
a real roster file to check the import against.

## Day 1 — Foundation, authentication, RBAC — done

- [x] Scaffold Next.js 16 + TypeScript strict, ESLint, Vitest, Playwright **[H]**
- [x] Local Supabase; CI pipeline: typecheck, lint, build, bundle scan, integration, e2e **[O]**
- [x] Migrations `0001` helpers, `0002` audit log, `0003` identity (RLS ships with each table) **[O]**
- [x] Custom access token hook adding `user_role`; refuses inactive accounts **[O]**
- [x] RLS for identity tables, tested as each role directly against the Data API **[O]**
- [x] Server Supabase clients; `server-only` + ESLint guard on the service client; bundle scan (test 14) **[O]**
- [x] Login (Turnstile-ready), logout, session proxy, role redirects, forced password change **[S]**
- [x] `requireRole` guard + role matrix over every admin route (test 12) **[O]**
- [x] App shells for the three roles **[S]**
- [x] Admin: users, classrooms, subjects; Excel roster import (dry run + batched commit); password reset **[S]**
- [x] Append-only audit log (test 13); login throttling per sign-in name **[O]**
- [x] Review of RLS and the token hook **[F]**
- [x] UI design system, sidebar shell, redesigned screens, responsive test at 360 / 768 / 1280 px (docs/07) **[S]**

**Gate met:** 103 integration tests and the browser flow pass locally; build is green; tests 12, 13, 14 pass.

Not verified on Day 1: Turnstile (needs the hosted project and real keys) and anything on hosted
Supabase or Vercel. Both are local-only so far.

## Day 2 — Question bank, import, scheduling

- [ ] Migrations `0003`, `0004` + RLS **[O]**
- [ ] Data API test: student cannot read questions, keys, exams, items (test 1) **[O]**
- [ ] Question CRUD API and editor (MCQ, essay), image upload to private bucket **[S]**
- [ ] Rich-text sanitization on write + XSS test **[O]**
- [ ] Bulk import: template, parser, validation, dry-run report, transactional commit; tests with bad files **[O]**
- [ ] Exam CRUD, item selection, classroom and staff assignment **[S]**
- [ ] `publish_exam` snapshot + tests (bank edit after publish does not change the paper) **[O]**
- [ ] Admin exam-policy API and screen; test that teachers cannot write policy (test 10, part) **[S]**
- [ ] Audit log entries for all of the above **[H]**

**Gate:** a teacher imports 200 questions, builds and publishes an exam for a classroom; test 1 passes.

## Day 3 — Exam engine and anti-cheating (highest risk)

- [ ] Migration `0005` + RLS **[O]**
- [ ] `start_attempt`, `get_attempt_paper` + tests 2, 3 **[O]**
- [ ] `sync_attempt` (batch upsert, sequence check, deadline, session) + tests 4, 11 **[O]**
- [ ] `submit_attempt` with MCQ grading + test 9; grading correctness tests **[O]**
- [ ] `report_violation`, `issue_unlock_code`, `redeem_unlock_code` + tests 5, 6, 7, 8, 10 **[O]**
- [ ] `finalize_expired_attempts` + `pg_cron` schedule + test **[O]**
- [ ] Student API routes for all of the above **[O]**
- [ ] Student exam shell: paper, navigation, timer, offline queue with replay **[S]**
- [ ] Violation detector, fullscreen gate, lock screen, code entry, suspended screen **[S]**
- [ ] Device compatibility check before the exam (fullscreen, visibility events, storage, clock offset, connection); result stored per student **[S]**
- [ ] Reconnect after a network drop: queued answers replay, attempt resumes with a new session **[S]**
- [ ] Teacher monitor with unlock-code issuing **[S]**
- [ ] Playwright: full lock/unlock/suspend flow (test 15) **[S]**
- [ ] k6 script and seed data; smoke run at 50 VUs on staging **[O]**
- [ ] Review of every student RPC function **[F]**

**Gate:** tests 1–11 and 15 pass; a student completes an MCQ exam end to end; k6 at 50 VUs has no errors.

## Day 4 — Essay grading, control dashboard, reports

- [ ] Essay answering in the exam shell (autosave of long text) **[S]**
- [ ] `grade_essay`, `release_results`, `get_attempt_result` + tests **[O]**
- [ ] Essay grading dashboard: by item, hidden names, rubric, progress **[S]**
- [ ] `reinstate_attempt`, `extend_attempt`, admin finalize + tests **[O]**
- [ ] Academic control dashboard: live exam counts, locked and suspended lists, actions **[S]**
- [ ] Reports: score table, statistics, item analysis **[S]**
- [ ] Export CSV/XLSX with formula-injection escaping + test **[O]**
- [ ] Audit log viewer and export **[S]**
- [ ] k6 at 100 and 300 VUs; record results; fix what they show **[O]**

**Gate:** mixed MCQ + essay exam runs from scheduling to released results and export; k6 at 300 VUs meets thresholds.

## Day 5 — Load, hardening, audit, release

- [ ] k6 at 500 and 600 VUs, 30-minute soak at 500 **[O]**
- [ ] Tune from evidence: indexes, pool sizes, compute size, client intervals **[O]**
- [ ] After each run, verify every answer k6 sent is in the database (no lost writes) **[O]**
- [ ] Cloudflare: WAF rules, school IP allow-list, origin lock to Cloudflare, SSL Full (strict) **[O]**
- [ ] Security headers and CSP; dependency audit **[O]**
- [ ] Monitoring: API error rate and latency (Vercel), database CPU / connections / slow queries (Supabase), alert thresholds, health endpoint **[O]**
- [ ] Full system audit: every table's RLS, every function's checks, secrets, student responses **[F]**
- [ ] Fix audit findings and re-run the full test suite **[O]**
- [ ] Production migration, admin bootstrap, backup and point-in-time recovery check **[O]**
- [ ] Operations runbook: exam-day checklist, what to do on outage, how to reinstate and extend **[S]**
- [ ] Pilot exam with one real classroom **[—]**

**Gate:** all 15 security tests pass; k6 thresholds met at 500 and the system stays up at 600; audit has no open high-severity finding.

## k6 plan

Scenario per virtual student: sign in → start attempt → fetch paper → `sync` every 20 s with an answer
change about every 30 s → 5% of students trigger one violation and unlock (codes pre-issued by a
teacher VU) → submit. All VUs start within 60 s and submit within the same 10 s.

| Run | VUs | Duration | Purpose |
|---|---|---|---|
| 1 | 50 | 5 min | Script and baseline |
| 2 | 100 | 10 min | Baseline |
| 3 | 300 | 15 min | First scaling evidence |
| 4 | 500 | 30 min | Target, with soak |
| 5 | 600 | 15 min | 20% headroom |

Pass thresholds:

| Metric | Threshold |
|---|---|
| `sync` p95 / p99 | < 500 ms / < 1500 ms |
| `start` + paper p95 | < 2 s |
| `submit` p95 | < 2 s |
| Failed requests | < 0.5%, and 0 lost answers |
| Database CPU | < 70% sustained at 500 VUs |
| Connections | No pool exhaustion errors |

Staging prerequisites: same compute size as production, 600 seeded students, Turnstile test keys, the
load generator's IP allow-listed in Cloudflare, Auth rate limits raised to match the test.

## Scope note

Five days covers all eleven modules only if the pre-Day 1 decisions are made on time and nothing is
added. If a day's gate is not met, the next day starts by finishing it. The first things to cut are
item analysis, XLSX export (CSV stays) and the audit log export.
