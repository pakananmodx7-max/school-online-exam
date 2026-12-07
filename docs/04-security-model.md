# 04 — Security Model

Status: controls for identity, the question bank, exam approval, the exam runtime (section 6),
grading and result publication are **built and tested** locally. An independent review was done on
Day 4; its findings and their status are in section 9. Still proposed: Turnstile, Cloudflare rules, CSP, and anything that
needs the hosted project. Each control has a test
listed in section 8; a control is not considered in place until that test passes.

## 1. Trust boundaries

| Zone | Trust | Consequence |
|---|---|---|
| Student browser | **None** | Anything it sends is a claim. It decides nothing about time, lock state, unlock count or score. |
| Teacher / admin browser | Authenticated, not trusted | Same input validation and authorization as students. |
| Next.js server (Vercel) | Trusted for authentication and validation | Holds the service-role key but uses it only for account creation and storage signing. |
| Postgres functions | **Authoritative** | The only place where exam rules are decided. |
| Supabase Data API | Internet-reachable | Must be safe when called directly with a student's JWT; RLS and function checks guarantee that. |

## 2. Authentication

- Supabase Auth, email + password. Students sign in with their student code, which the server maps to
  a synthetic email. No self sign-up; public sign-ups are disabled in the project.
- Session in httpOnly, `Secure`, `SameSite=Lax` cookies through `@supabase/ssr`. No token is readable
  by page JavaScript.
- The BFF verifies the JWT signature locally against the project's JWKS (asymmetric signing keys), so
  the hot path does not call the Auth server.
- Cloudflare Turnstile on the login form only. The token is verified by Supabase Auth (captcha
  protection enabled), not just by the UI.
- First-login password change for imported accounts. Initial passwords are generated, shown once in
  the import result, and never stored in plaintext.

## 3. Authorization (RBAC)

Three layers; each is sufficient alone for the data it guards.

1. **Route layer** — middleware redirects by role; each Route Handler calls `requireRole(...)`.
2. **RLS** — every table has RLS enabled with default deny (matrix in the schema document).
3. **Function layer** — every RPC re-checks `auth.uid()`, the role claim, ownership of the attempt or
   membership in `exam_staff`.

The role comes from `profiles.role`. RLS and every function look it up in the table, so a role change
or a deactivation takes effect on the next request. The JWT also carries the role (custom access token
hook), used only for early page redirects. Only an admin can change a role, a student account can
never become staff, the last active admin cannot be removed, and each change is audit-logged.

## 4. Secrets

| Secret | Location | Rule |
|---|---|---|
| Supabase service-role key | Vercel server env, GitHub Actions secret | Imported in one module guarded by `server-only`. CI greps the built client bundle for the key and for the string `service_role` and fails on a match. |
| Database password / pooler URL | Vercel server env, CI | Server only. |
| Turnstile secret | Supabase Auth settings | Not in the app. |
| Publishable (anon) key | Server env | Not secret, but not shipped to the browser either, since the browser never talks to Supabase. |

No secret has a `NEXT_PUBLIC_` name. `.env*` files are git-ignored; `.env.example` holds names only.

## 5. Answer-key confidentiality

- Keys, model answers and rubrics are in `question_keys` and `exam_item_keys`, separate from content.
- Students have no `SELECT` on any question or exam table, and no API role can write them directly.
- A frozen exam item's `content` holds only the stem and options, with option ids generated at
  submission, so the ids in the bank (and the bank's key) say nothing about the paper.
- Staff see keys only for exams they created or staff; another teacher's exam is reported as not found.
- `get_attempt_paper` is the single student read path and does not reference a key table.
- Scores and correctness are never returned by `sync` or `submit`. Results appear only after release.
- Option IDs are random UUIDs and option order is shuffled, so neither position nor ID hints at the
  answer.
- TypeScript: student response types are separate from staff types, so a key field cannot be added to
  a student response by accident without a type error.

## 6. Anti-cheating enforcement

### 6.0 Exam approval (built)

- Only an Academic Admin can approve or return an exam (`review_exam` checks the role in the
  database; the route also requires it). Returning requires a reason.
- A teacher cannot edit an exam that is waiting for approval or approved. `reopen_exam` is the only
  way back to an editable state, and it withdraws the approval, so nothing reaches students without
  being approved in exactly the form they will see.
- Every submission is kept as a numbered version with who submitted, who reviewed, when, and the note.

### 6.1 What the browser does and what the server does

| Step | Browser | Server |
|---|---|---|
| Detect | `visibilitychange`, `blur`, `fullscreenchange` | Heartbeat gap; session takeover |
| Record | Sends the event | Stamps server time, IP, user agent; stores in `attempt_events` |
| Lock | Shows the lock screen | Sets `status = 'locked'`; **refuses every answer write and paper read** |
| Unlock | Sends the code | Verifies hash, expiry, single use, tries; increments `unlock_count` |
| Suspend | Shows the suspended screen | Sets `status = 'suspended'` when a violation arrives with no unlocks left |
| Time | Displays a countdown | Compares `now()` with `deadline_at` on every write |

If the student removes the lock screen with developer tools, they see a page whose saves are refused
(`ok: false`, `ATTEMPT_LOCKED`) and whose paper endpoint returns no questions.

### 6.2 Lock and unlock rules

- A violation while `in_progress` locks the attempt. With the default policy the sequence is:
  violations 1, 2 and 3 → locked, each needing a code; the 4th violation → suspended.
- `max_unlocks` is set by the Academic Admin per exam, from 0 to 3. The database constraint caps it
  at 3. Teachers cannot change it.
- Unlock codes: 6 digits from a cryptographic random source, valid for one attempt only, 5-minute
  default lifetime, single use, dead after 5 wrong tries, at most one live code per attempt. Stored
  hashed; the plaintext is returned once to the issuing teacher.
- A teacher can issue a code only for an exam they are staff on, and only while the attempt is locked.
- Only an Academic Admin can reinstate a suspended attempt, and must give a reason. Reinstating does
  not give back unlocks: the next violation suspends again.
- A code is bound to one attempt (and through it to the student and the exam): its hash includes the
  attempt id, and it is looked up only among that attempt's codes.
- Lock, suspension and expiry never modify `attempt_answers`.
- Every step is written to `attempt_events` with the server timestamp, and staff actions also to
  `audit_logs`.

### 6.3 Server-side signals that do not depend on honest client code

- **Re-entry**: loading the exam page again — refresh, closing and reopening the browser, opening it
  on another device — goes through `start_attempt`, and the server itself counts that as one
  violation and locks (or suspends when no unlock is left). A page modified not to report anything is
  locked all the same. Saved answers are untouched. A network drop alone never causes this, because
  the page stays loaded and only resends. After an Academic Admin reinstates a suspended attempt, the
  one entry that follows is free; unlocks already used are not given back.

- **Heartbeat gap**: the page calls `sync` at least every 20 seconds. If none arrives for longer than
  `heartbeat_gap_seconds` while the attempt is in progress, the next request (a `sync` or a re-entry)
  records a `heartbeat_gap` event. By default this is a flag on the
  teacher's monitor; the admin can set it to lock. It is not a lock by default because school Wi-Fi
  drops would then punish honest students.
- **Single session**: each entry to an attempt rotates `session_id`. Requests carrying an old one are
  refused and a `session_takeover` event is recorded, so one account cannot sit the exam from two
  browsers at once.

### 6.3a The paper cannot change under a student

Once any student has started, the exam cannot be withdrawn, edited or archived, by its owner or by an
admin. Independently of that, triggers make frozen questions and keys impossible to update or delete
for every role including the database owner, and a version that is in use cannot be altered or
removed. Editing a question in the bank only affects versions created afterwards. The one way to stop
an exam that has gone wrong is the Academic Admin's emergency cancellation, which needs a reason, is
audit-logged, and deletes nothing.

### 6.4 Events are evidence, not verdicts

`attempt_events` records what was observed (tab hidden, fullscreen left, heartbeat gap, session
takeover) with server time. The system applies the configured consequence (lock, suspend) but never
stores or displays a conclusion that a student cheated. Reports show events and counts; deciding what
they mean is for the teacher and the Academic Admin, and a reinstatement with a reason is the recorded
outcome of that decision. A dropped Wi-Fi connection and a deliberate tab switch can look the same to
the browser.

### 6.5 Residual risk

A student who modifies the page can stop it from reporting tab switches. The heartbeat and session
checks narrow this but do not close it, and nothing here detects a phone or a neighbour. These
controls deter and document; they do not replace an invigilator in the room. This should be stated in
the school's exam procedure.

## 7. Other controls

| Threat | Control |
|---|---|
| IDOR (reading another student's attempt) | Attempt ownership checked in every function; `404` for attempts that are not the caller's. |
| Replay or double submit | `client_seq` on answers, `client_event_id` on violations, `idempotency_key` on submit. |
| Race conditions on unlock count | `SELECT … FOR UPDATE` on the attempt row in every state-changing function. |
| SQL injection | Parameterized RPC calls only; no dynamic SQL in functions; `search_path = ''`. |
| XSS through question or essay text | Question and essay text is plain text, stored as typed and rendered as text nodes (no HTML rendering anywhere). CSP with nonces is Day 5. |
| CSRF | SameSite cookies, `Origin` check, JSON-only bodies. |
| Malicious upload | Type and size checks; files are parsed on the server and never stored. Word import reads two XML parts only, stops decompressing past a fixed size (zip-bomb guard) and never follows external references. Formula-injection escaping on export (Day 4). |
| Credential stuffing | Turnstile, per-identifier limits, Supabase Auth limits. |
| Bots and scanners | Cloudflare WAF managed rules. Rate rules keyed per session, with the school's egress IPs allow-listed, because all students share an address. |
| Origin bypass | Vercel deployment accepts traffic only with the Cloudflare-set secret header; preview deployments protected. |
| Log tampering | `audit_logs` and `attempt_events` are append-only by grant and by trigger. |
| Data exposure in transit | HTTPS only, HSTS, Cloudflare SSL mode Full (strict). |
| Privacy | Only name, student code and classroom are stored. No camera, microphone or screen capture. IP and user agent are kept for exam events. Retention period to be set by the school. |

### 7.1 Scores and results

- A student's score exists only in the database until release. `submit` returns no score; the result
  endpoint returns nothing until the exam is over **and** results are released.
- Results cannot be released, or scheduled to release, while any student can still be answering, so a
  finished student cannot pass information derived from scores to one still sitting the exam.
- The result contains points and the teacher's comment. It is built without reading
  `exam_item_keys`, model answers or rubrics.
- Only the exam's owner, its graders and the Academic Admin can grade; only the owner and the admin
  can publish. Every grade is written by `grade_essay`, which checks the range against the frozen
  paper and writes the old and new value to `audit_logs`. Changing a grade after release needs a
  reason. Multiple-choice points are computed once at submission from the frozen key and no API role
  can write them.

## 8. Security tests that gate completion

| # | Test | Level |
|---|---|---|
| 1 | With a student JWT, direct `SELECT` on `questions`, `question_keys`, `exam_items`, `exam_item_keys`, `attempts`, `attempt_answers` returns no rows or permission denied | Data API — **passing** (`tests/db/exam-rls.test.ts`, `tests/db/attempts.test.ts`; also covers writes and staff functions) |
| 2 | `get_attempt_paper` output contains no key, rubric or model-answer field or value | Data API and API — **passing** |
| 3 | Student A cannot read, sync, submit or unlock student B's attempt | Data API — **passing** |
| 4 | `sync` is refused when locked, suspended, submitted, cancelled, after the deadline, or with a stale session | Data API — **passing** |
| 5 | Saved answers are identical before and after lock, unlock, suspension, reinstatement, close and cancel | Data API — **passing** |
| 6 | Violations 1–3 lock; the violation after the third unlock suspends; `max_unlocks = 0` suspends on the first | Data API — **passing** |
| 7 | Unlock code: wrong code, expired code, reused code, another attempt's code, a code after five wrong tries — all refused | Data API — **passing** |
| 8 | 20 parallel `redeem_unlock_code` calls with a valid code produce exactly one unlock | Data API — **passing** |
| 9 | 20 parallel `submit` calls produce one submission and one grade | Data API — **passing** |
| 10 | Teacher cannot issue a code for an exam they do not staff (a grader cannot either); teacher cannot write `exam_policies` | Data API — **passing** |
| 11 | Sending fake timestamps does not extend the attempt; after the deadline the server refuses answers and submits | Data API — **passing** |
| 12 | Each role is refused on the other roles' routes | Integration — **passing** |
| 13 | `UPDATE` / `DELETE` / `TRUNCATE` on `audit_logs` and `attempt_events` fails for every role | Data API — **passing** |
| 14 | Built client bundle contains no service-role key | CI script — **passing** |
| 19 | Re-entry: a refresh or second device locks without any report from the page; counted once; the grace period and the one free entry after reinstatement behave as specified; answers unchanged | Data API and Playwright — **passing** (`tests/db/day4.test.ts`, `tests/e2e/day3.spec.ts`) |
| 20 | Flooding events (thousands of takeovers, failed codes or reports) cannot stop a violation from locking, and cannot fill storage without bound | Data API — **passing** |
| 21 | Essay grading: only owner / grader / admin; range and item checks; unsubmitted attempts refused; a changed grade after release needs a reason; audit row written | Data API and API — **passing** |
| 22 | Results: hidden before release and while the exam is open; release refused while open; the student's result contains no key, model answer or rubric; another student's result is unreachable | Data API, API and Playwright — **passing** (`tests/e2e/day4.spec.ts`) |
| 23 | Device check: browser and system come from the request, claimed values are ignored; students cannot read the table; staff outside the exam are refused | Data API and API — **passing** |
| 15 | Full lock → code → unlock → fourth violation → suspended → reinstated → submitted flow in a real browser, each step checked in the database; nothing the student's browser received contains a key or score | Playwright — **passing** (`tests/e2e/day3.spec.ts`) |
| 16 | Approval workflow: teacher cannot approve; return needs a reason; no edits while pending or approved; reopening forces re-approval; versions are kept; bank edits do not change a frozen version; frozen content holds no key | Integration — **passing** (`tests/api/exam-approval.test.ts`) |
| 18 | The paper is immutable once a student has started: no withdraw, edit, archive or delete; frozen items and keys cannot be changed even by the database owner; emergency cancel is admin only with a reason | Data API — **passing** |
| 17 | Question import: all-or-nothing; content that could not be imported is marked and cannot be saved; database rules hold when the API is bypassed | Integration — **passing** (`tests/api/question-import.test.ts`) |

Database tests run with Vitest against the real Data API using real signed-in users of each role,
instead of pgTAP as first planned: this exercises the same path an attacker would use, including the
token hook.

## 9. Security review (Day 4)

An independent review (Fable) covered every student function, the Data API grants and RLS, answer-key
exposure, score changes, lock bypass, sessions and answer submission, and attacks by modifying the
page. Confirmed sound: grants and RLS on every table, key non-exposure in every student response,
score integrity, lock enforcement on writes and paper reads, unlock-code handling, staff route
checks, CSRF and cookie settings.

No Critical finding. One High finding, fixed.

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | High | A cap on stored events (added during Day 4) let a student who flooded events make later violations stop locking | **Fixed** before release of the change: caps are per type and affect storage only; test 20 |
| 2 | Medium | Results could be released or scheduled while the exam was still open | **Fixed**: `RESULT_EXAM_STILL_OPEN`; test 22 |
| 3 | Low | A start racing with `close_exam` could create an attempt in a closed exam | **Fixed**: share lock on the exam row; tested |
| 4 | Low | A `fullscreen_exit` report on an exam that does not require fullscreen refreshed "last seen" and hid a heartbeat gap | **Fixed**; tested |
| 12 | Low | Word import decompression limit was generous | **Reduced** to 8 MB |
| 5 | Medium | Login throttle: someone who knows a student code can lock that student out by failing logins; the check and the record are not one atomic step; code and email are counted separately; old rows are not pruned | **Open** — Day 5, with Turnstile and Cloudflare rate rules |
| 6 | Low–Medium | Rules enforced only in the app's API (forced password change, current password required to change it) could be bypassed by calling Supabase Auth directly with the publishable key. Exam data is not affected | **Open** — depends on hosted Auth settings; verify on staging |
| 7 | Low | `submit_attempt` and `redeem_unlock_code` are bound to the signed-in student, not to the current page session | **Open** — accepted for now: both need the student's own login, and the code still comes from a teacher |
| 8 | Low | Client IP is taken from the first `X-Forwarded-For` hop; login audit rows have no IP | **Open** — fix when Cloudflare is in front (use its header) |
| 9 | Low | The current-password check is not throttled; sessions may survive an admin password reset | **Open** — verify on hosted Auth |
| 10 | Info | A suspended attempt is not finalized automatically; its result stays "not submitted" until the admin acts. A student removed from a classroom mid-exam keeps working | **Open** — operational note for the runbook |
| 11 | Info | A question's owner can edit it while it sits in another teacher's draft exam (approved papers are frozen and unaffected) | **Open** |
| 13 | Info | The session id travels in a GET query string (not a credential by itself; the login cookie is still required) | **Open** |

Inherent limits, unchanged: tab switches are reported by the page, so a modified page can hide them
(re-entry and heartbeat checks do not depend on it); the questions a student has already loaded stay
in the browser's memory while locked; heartbeat gaps flag by default instead of locking.
