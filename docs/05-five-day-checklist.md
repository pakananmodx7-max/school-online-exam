# 05 — Five-Day Development Checklist

Rules for every item:

- A box is ticked only when its test passes in CI. "Written" is not "done".
- Migration first, then function, then test, then API, then UI.
- `main` stays buildable. Each day ends with a green pipeline and a tagged commit.
- Model tag after each item: **[F]** Fable, **[O]** Opus, **[S]** Sonnet, **[H]** Haiku.

Order is by risk: exam integrity and data safety first, reporting polish last.

## Before Day 1 — decisions needed from the school

- [ ] Supabase plan and compute size (plan assumes Pro, Small or larger) and Vercel Pro
- [ ] Domain on Cloudflare, and the school network's public IP addresses
- [ ] Student devices: computers / Chromebooks / iPads (fullscreen does not work on iPhones)
- [ ] Student sign-in identifier (plan assumes student code + password)
- [ ] Confirm: the timer keeps running while an attempt is locked
- [ ] Confirm: an Academic Admin may reinstate a suspended attempt
- [ ] Sample roster file and sample question file in the school's real format

## Day 1 — Foundation, authentication, RBAC

- [ ] Scaffold Next.js + TypeScript strict, ESLint, Prettier, Vitest, Playwright **[H]**
- [ ] Local Supabase; CI pipeline: typecheck, lint, unit, database tests, build **[O]**
- [ ] Migrations `0001`, `0002`, `0006`: helpers, identity, audit log **[O]**
- [ ] Custom access token hook adding `user_role` **[O]**
- [ ] RLS for identity tables + pgTAP tests **[O]**
- [ ] Server Supabase clients; `server-only` guard on the admin client; bundle-leak CI check (test 14) **[O]**
- [ ] Login with Turnstile, logout, session middleware, role redirects **[S]**
- [ ] `requireRole` guard + role-matrix test (test 12) **[O]**
- [ ] App shells for the three roles **[S]**
- [ ] Admin: users, classrooms, subjects; roster import (dry run + commit) **[S]**
- [ ] Review of RLS and the token hook **[F]**

**Gate:** three seeded users sign in and reach only their own area; tests 12, 13, 14 pass; build green.

## Day 2 — Question bank, import, scheduling

- [ ] Migrations `0003`, `0004` + RLS **[O]**
- [ ] pgTAP: student cannot read questions, keys, exams, items (test 1) **[O]**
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
