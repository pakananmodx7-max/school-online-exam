# 05 — Five-Day Development Checklist

Rules for every item:

- A box is ticked only when its test passes. "Written" is not "done".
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

## Day 2 — Question bank, import, exams and approval — done

Decisions confirmed for Day 2: teacher submits → Academic Admin approves or returns with a reason;
paste text and Word are the import methods, text only, with a preview; every submission is kept as a
version, and editing an approved exam requires approval again.

- [x] Migrations `0004` question bank, `0005` exams / policies / versions, RLS with each table **[O]**
- [x] Data API test: student cannot read or write questions, keys, exams, items, or call staff functions (test 1, question and exam tables) **[O]**
- [x] Question bank API and screen: MCQ (2–6 choices, one answer) and essay (model answer, rubric); archive and restore **[S]**
- [x] Import by pasted text and by Word `.docx`: parser, preview with per-question problems, edit in place, all-or-nothing save; tests with bad input **[O]**
- [x] Nothing dropped silently: pictures and equations are marked in place, counted, and block saving until the teacher rewrites or removes them; unplaced lines and missing numbers are listed **[O]**
- [x] Exam builder in five steps: details → questions → check answer key → classrooms and time → review and submit **[S]**
- [x] Approval workflow: `submit_exam` snapshot into a version, `review_exam` (approve / return with reason), `reopen_exam` (withdraws approval) + tests (test 16) **[O]**
- [x] Admin approval queue, review page with the frozen paper and key, exam schedule tab **[S]**
- [x] Result publication settings stored per exam: total only / per question without answers; hidden until a release time **[O]**
- [x] Admin unlock-policy API and screens (default and per exam); test that teachers cannot write policy (test 10, part) **[S]**
- [x] Student schedule from real data (approved exams of the student's classrooms; no paper content) **[S]**
- [x] Audit log entries for all of the above **[O]**
- [x] Browser test of the whole flow; every new page in the responsive test at 360 / 768 / 1280 px **[S]**

**Gate met:** a teacher imports 200 questions in one request (integration test), builds an exam and
submits it; the admin returns it, then approves the resubmission; the student sees it; test 1 passes
for the question and exam tables. 218 integration tests and 14 browser tests pass locally.

Moved out of Day 2:

- Images on questions (needs a storage bucket) and importing pictures or equations from Word — not scheduled; the import tells the teacher instead
- Spreadsheet question import — dropped in favour of paste / Word
- Rich text in questions — dropped; questions are plain text, so no sanitizer is needed
- Assigning proctors and graders to an exam → Day 3 (only the creator is staff today)
- Essay grading screens (by classroom and student, rubric, per-item scores, save and continue) and the student result page with the "not final until essays are graded" label → Day 4, as planned. Day 2 stores the settings only.

Known limits: `.doc` (old Word format) is refused with an explanation; a Word table is read as plain
lines; the "enter exam" button does not exist yet, the student sees the schedule only.

## Day 3 — Exam engine and exam security — done, except load testing and the final review

- [x] Migration `0006` attempts + RLS; `reopen_exam` refused once an attempt exists; proctor and grader assignment **[O]**
- [x] Approved exam immutability in PostgreSQL: frozen items and keys can never change; a version in use cannot be altered or deleted; an exam with attempts cannot be withdrawn, edited or archived (test 18) **[O]**
- [x] `start_attempt`, `get_attempt_paper` + tests 2, 3 **[O]**
- [x] `sync_attempt` (batch upsert, sequence check, deadline, session) + tests 4, 11 **[O]**
- [x] `submit_attempt` with MCQ grading + test 9; grading correctness tests **[O]**
- [x] `report_violation`, `issue_unlock_code`, `redeem_unlock_code` + tests 5, 6, 7, 8, 10 **[O]**
- [x] `finalize_expired_attempts` + `pg_cron` schedule (migration `0007`) + test **[O]**
- [x] `reinstate_attempt`, `extend_attempt`, admin finalize, `close_exam`, `cancel_exam` + tests (brought forward from Day 4) **[O]**
- [x] Student and staff API routes for all of the above; role matrix extended **[O]**
- [x] Student exam page: paper, navigation, answered / flagged status, timer from the server clock, submit confirmation **[S]**
- [x] Autosave on change, heartbeat every 20 s, on-device queue replayed after a network drop **[S]**
- [x] Violation detector (tab switch, window blur, fullscreen exit), lock screen, code entry, suspended screen **[S]**
- [x] Resume after refresh or closing the browser; a second device takes the session over **[S]**
- [x] Exam control for teachers and the Academic Admin: counts, student list, unlock codes, event history, staff, close, reinstate, add time, emergency cancel **[S]**
- [x] Playwright: full lock / unlock / suspend / reinstate flow (test 15), offline and refresh, timeout, admin actions; new pages at 360 / 768 / 1280 px **[S]**
- [x] Device check result stored per student — done on Day 4
- [ ] k6 script and seed data; smoke run at 50 VUs on staging — **not started: there is no staging project yet**
- [x] Review of every student RPC function **[F]** — done on Day 4

**Gate:** tests 1–11, 13, 15 and 18 pass, and a student completes an MCQ exam end to end in the
browser test. 288 integration tests and 21 browser tests pass locally. The k6 part of the gate is
**not met**; nothing about capacity has been measured, so no claim about 500 concurrent students
can be made yet.

Behaviour worth knowing:

- Refreshing or closing the exam page counts as leaving it. The answers are kept and the student
  gets back in, but the attempt comes back locked and needs a code. A dropped connection alone does
  not lock. (Since Day 4 the server decides this itself; see Day 4.)
- Reinstating a suspended attempt does not give back unlocks; the next violation suspends again.
- An exam opens and closes by its schedule. Staff can close early or (admin) cancel; there is no
  manual "open now" or re-open.
- Essay questions can be answered and are saved, but grading them is Day 4.

## Day 4 — Essay grading, results, device checks, security review — done, except load testing, reports and export

Done (each with passing tests):

- [x] Migration `0008` **[O]**
- [x] Refresh policy confirmed by the school, enforced in PostgreSQL: refresh, reopening the browser or another device = one violation and a lock; a network drop alone is not; answers kept; reinstatement gives one free entry and no unlocks back (tests 19) **[O]**
- [x] Students are told before starting that refreshing locks the exam **[S]**
- [x] `grading_overview`, `grading_attempt`, `grade_essay` + tests 21 **[O]**
- [x] Essay grading screen: ordered by classroom and seat number, names shown, score per question, rubric and model answer, teacher comment, saved per question so grading can continue later, status per student and progress counts **[S]**
- [x] `set_result_publication`, `get_my_result` + tests 22: multiple-choice score automatic, essay score added when grading is complete, total and per-question views, scheduled release, provisional vs final, never the answer key **[O]**
- [x] Publication card for the owner / admin; student result page and schedule link **[S]**
- [x] `device_checks`: one record per student per check with browser, system, fullscreen and connection results; readiness view for exam staff; no mock data (test 23) **[O][S]**
- [x] Security review of every student function, Data API and RLS, key exposure, score changes, lock bypass, sessions, modified-page attacks **[F]** — no Critical; one High, fixed. Report: `04-security-model.md` section 9
- [x] Playwright: device check → readiness view → exam with an essay → release refused while open → provisional result → grading → final result → hide; new pages at 360 / 768 / 1280 px **[S]**

Verified locally on the final commit: typecheck, lint, build, bundle scan, 325 integration tests,
22 browser tests.

Not done:

- [ ] k6 script, seed data and any load run — **there is still no staging project**. No capacity claim can be made.
- [ ] Reports: score table per classroom, statistics, item analysis
- [ ] Export CSV/XLSX with formula-injection escaping
- [ ] Audit log viewer and export
- [ ] Seat numbers: the column exists and ordering uses it, but there is no screen or import column to fill it yet, so lists currently fall back to student code within a classroom
- [ ] "Essays waiting for grading" on the teacher dashboard
- [ ] Clearing a saved essay score back to "ungraded" (a score can be changed, not removed)
- [ ] Open review findings 5–11 and 13 (none Critical or High)

**Gate:** a mixed MCQ + essay exam runs from scheduling to released results in the browser test — met.
The export and k6 parts of the gate are **not met**.

## Day 5 — Load, hardening, audit, release

- [ ] Carried over: k6 script and seed data, runs at 50 / 100 / 300 VUs; reports; CSV export; audit log viewer; seat numbers **[O][S]**
- [ ] Carried over from the review: atomic login throttle with pruning and Turnstile (finding 5); hosted Auth settings checked against findings 6 and 9; client IP from the Cloudflare header (finding 8) **[O]**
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

**Gate:** all security tests pass; k6 thresholds met at 500 and the system stays up at 600; audit has no open high-severity finding.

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
