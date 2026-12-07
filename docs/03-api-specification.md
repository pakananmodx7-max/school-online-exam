# 03 — API Specification

Status: **proposed**. All endpoints are Next.js Route Handlers under `/api`. They are a thin layer:
authenticate, validate with zod, call one database function or query, map the result.

## 1. Conventions

- **Auth**: httpOnly session cookie set at login. No bearer tokens in browser JavaScript.
- **CSRF**: cookies are `SameSite=Lax`; every non-GET request must carry `Origin` matching the app
  origin and `Content-Type: application/json`.
- **Role column** below: `S` student, `T` teacher, `A` academic admin. "T*" means a teacher who is
  staff on that exam.
- **Time**: ISO 8601 UTC. Every student exam response includes `server_now`.
- **Caching**: all `/api/**` responses are `Cache-Control: no-store`.

Success envelope:

```json
{ "data": { } }
```

Error envelope:

```json
{ "error": { "code": "ATTEMPT_LOCKED", "message": "…", "details": { } } }
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body or query failed schema validation |
| 401 | `UNAUTHENTICATED` | No valid session |
| 403 | `FORBIDDEN` | Wrong role, not owner, not exam staff |
| 404 | `NOT_FOUND` | Also returned when the caller may not know the resource exists |
| 409 | `EXAM_NOT_OPEN`, `ATTEMPT_EXPIRED`, `ATTEMPT_SUBMITTED`, `SESSION_SUPERSEDED`, `INVALID_STATE` | State conflict |
| 422 | `UNLOCK_CODE_INVALID` | Wrong, expired or used code; `details.tries_left` |
| 423 | `ATTEMPT_LOCKED`, `ATTEMPT_SUSPENDED` | Writes refused until unlocked or reinstated |
| 429 | `RATE_LIMITED` | Per-user limit hit |

## 2. Authentication

| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | public | Body `{ identifier, password, turnstile_token }`. The server passes the Turnstile token to Supabase Auth, which verifies it. Sets the session cookie. Response `{ role, full_name }`. |
| POST | `/api/auth/logout` | any | Clears the session. |
| GET | `/api/auth/me` | any | `{ id, role, full_name }`. |
| POST | `/api/auth/password` | any | Change own password; the current password is re-checked. Mandatory while the account has a temporary password: until then every other API answers `403 PASSWORD_CHANGE_REQUIRED`. |

There is no self-registration. Accounts are created by the admin roster import.

## 3. Student — exam runtime (built)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/student/exams` | Schedule: `{ server_now, items: [{ id, title, subject_name, opens_at, closes_at, duration_minutes, item_count, exam_status, attempt_id, attempt_status, result_available }] }`. |
| POST | `/api/student/exams/{examId}/attempt` | Start or come back. Body `{ device? }`. Returns the state plus `session_id` and `resumed`. Coming back replaces the previous session **and counts as leaving the exam page**: an attempt that was in progress comes back `locked` (or `suspended` when no unlock is left). |
| GET | `/api/student/exams/{examId}/result` | The student's own result, `no-store`. `{ available: false, why, release_at }` before release; afterwards `{ available: true, score, total_points, is_final, auto_score, essay_score, essay_pending, items? }`. `items` only when the exam shows per-question scores. Never keys. `404` when the student has no attempt. |
| POST | `/api/student/device-checks` | Body `{ exam_id?, fullscreen_ok, visibility_ok, storage_ok, connection_ok, latency_ms?, clock_skew_seconds?, screen?, touch_points? }`. The server reads browser and system from the User-Agent header; anything the body claims about them is ignored. `201` with `{ ready, browser, os, device_type }`. |
| GET | `/api/student/attempts/{id}?session_id=` | State, and while `in_progress` the paper (`items`) and saved `answers`. No key data ever. |
| POST | `/api/student/attempts/{id}/sync` | Autosave + heartbeat. Body `{ session_id, answers: [{ item_id, option_id?, text?, seq }] }`. Returns `accepted: [{ item_id, seq }]`. |
| POST | `/api/student/attempts/{id}/violations` | Body `{ session_id, type, client_event_id }`, `type` = `tab_hidden` / `window_blur` / `fullscreen_exit`. |
| POST | `/api/student/attempts/{id}/unlock` | Body `{ code }`. On success a new `session_id`. |
| POST | `/api/student/attempts/{id}/submit` | Body `{ idempotency_key }`. Idempotent. No score. |
| GET | `/api/student/attempts/{id}/result` | Day 4. |

Every runtime answer carries the state:

```json
{ "data": { "ok": true, "status": "in_progress", "server_now": "…", "deadline_at": "…",
            "unlocks_used": 1, "max_unlocks": 3, "require_fullscreen": true } }
```

Expected refusals come back with **HTTP 200**, `ok: false` and a `reason`
(`ATTEMPT_LOCKED`, `ATTEMPT_SUSPENDED`, `ATTEMPT_SUBMITTED`, `ATTEMPT_CANCELLED`, `SESSION_REPLACED`,
`ATTEMPT_NOT_LOCKED`, `UNLOCK_CODE_INVALID`), because the page needs the current state either way and
the events recorded during the call must be kept. HTTP errors are used for: not signed in (`401`),
wrong role (`403`), an attempt or exam that is not the caller's (`404`), a malformed body (`400`), and
an exam that cannot be started (`409` with `EXAM_NOT_OPEN_YET`, `EXAM_WINDOW_ENDED`, `EXAM_NOT_OPEN`).

Client behaviour the server is designed for: call `sync` when an answer changes and at least every
20 seconds; keep unsent answers and retry with the same `seq`; compute the countdown from
`deadline_at − server_now`, never from the device clock.

## 4. Teacher

T = teacher, A = academic admin, T* = teacher who staffs the exam. "owner" = the creator.

### Built (Day 2)

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/api/teacher/lookups` | T, A | Active subjects and classrooms (with student counts) for pickers. |
| GET, POST | `/api/teacher/questions` | T, A | List (`subject_id`, `type`, `q`, `mine=1`, `archived=1`, `page`, `page_size` ≤ 100) / create. |
| GET, PATCH, DELETE | `/api/teacher/questions/{id}` | read: T, A; write: owner, A | Read with key / replace / archive. |
| POST | `/api/teacher/questions/import/parse` | T, A | Preview only. JSON `{ text }` (≤ 400,000 chars) or multipart `file` (`.docx`, ≤ 5 MB). Writes nothing. |
| POST | `/api/teacher/questions/import/commit` | T, A | `{ subject_id, questions[1..200], exam_id? }`. All or nothing. With `exam_id`, appends to that draft exam. |
| GET, POST | `/api/teacher/exams` | T, A | List (`status`, `mine=1`; teachers get their own, admins get all) / create a draft. |
| GET, PATCH, DELETE | `/api/teacher/exams/{id}` | owner, A | Detail with paper, classrooms, versions and policy / update while `draft` or `returned` / archive. |
| PUT | `/api/teacher/exams/{id}/questions` | owner, A | `{ items: [{ question_id, points? }] }` — the whole ordered paper. |
| PUT | `/api/teacher/exams/{id}/classrooms` | owner, A | `{ classroom_ids }`. |
| POST | `/api/teacher/exams/{id}/submit` | owner, A | Freeze a version and send for approval. |
| POST | `/api/teacher/exams/{id}/reopen` | owner, A | Back to draft; an approval is withdrawn. |
| GET | `/api/teacher/exams/{id}/versions/{versionId}` | owner, T*, A | Frozen paper of one version, with its key. |

Refusals carry a reason code: `400 VALIDATION_ERROR` or `409 CONFLICT` with
`error.details.reason`, for example `EXAM_NO_CLASSROOMS`, `EXAM_WINDOW_PAST`, `EXAM_NOT_EDITABLE`.
The list of codes and their Thai text is in `lib/exams/labels.ts`. Another teacher's exam answers
`404`.

#### Question import

Two sources, text only: pasted text and Word (`.docx`). `.doc` is refused with an explanation.

Accepted layout (see `lib/questions/parse.ts`): a question starts with a number (`1.`, `1)`,
`ข้อ 1`, Thai digits); choices are labelled ก–ฉ or A–F, one per line or several on a line; the answer
is marked with `*` on the choice or an answer line (`เฉลย: ข`, `ตอบ ข`, `Answer: B`); points with
`คะแนน: 2` or `(2 คะแนน)`; a question without choices is an essay, with optional `แนวคำตอบ:` and
`เกณฑ์:` lines. In Word files, automatic numbering is reconstructed.

`parse` returns:

```json
{ "data": {
  "source":  { "kind": "docx", "images": 2, "equations": 1, "tables": 0, "unlabelled_list_items": 0 },
  "summary": { "found": 40, "ready": 37, "need_fixing": 3, "unparsed_lines": 1, "missing_numbers": [12] },
  "questions": [ { "number": 1, "line": 3, "type": "mcq", "stem": "…", "points": 1,
                   "options": [ { "label": "ก", "body": "…", "is_correct": false } ],
                   "model_answer": null, "rubric": null,
                   "issues": [ { "level": "error", "code": "NO_ANSWER", "message": "…" } ] } ],
  "unparsed": [ { "line": 1, "text": "…" } ]
} }
```

Nothing is dropped silently:

- a picture or an equation is replaced in place by the marker `[รูปภาพที่นำเข้าไม่ได้]` /
  `[สมการที่นำเข้าไม่ได้]`, counted in `source`, and raises an `error` issue on that question;
- `commit` refuses any question that still contains a marker, so the teacher must rewrite or remove it;
- lines that belong to no question are returned in `unparsed`; gaps in numbering in `missing_numbers`;
- tables and list styles that cannot be reproduced are counted so the page can warn.

Not built: spreadsheet question import, images on questions.

### Built (Day 3) — exam control

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/api/teacher/exams/{id}/monitor` | T*, A | Counts (assigned, not started, in progress, locked, suspended, submitted, cancelled) and one row per assigned student. |
| GET, PUT | `/api/teacher/exams/{id}/staff` | read: T*, A; write: owner, A | Proctors and graders. Body `{ staff: [{ teacher_id, duty }] }`. |
| POST | `/api/teacher/exams/{id}/close` | owner, A | End the exam now; open attempts are submitted. |
| GET | `/api/teacher/attempts/{id}/events` | T*, A | Event history of one attempt. |
| POST | `/api/teacher/attempts/{id}/unlock-code` | owner / proctor, or A (A only when the policy says so) | Issue a one-time code. `201`. |

### Built (Day 4) — grading, results, readiness

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/api/teacher/exams/{id}/grading` | owner, grader, A | Students ordered by classroom, seat number, code; names shown; grading state and scores per student; essay questions with model answer and rubric. |
| GET | `/api/teacher/attempts/{id}/grading` | owner, grader, A | One student's essay answers with saved points and comments. |
| PUT | `/api/teacher/attempts/{id}/grades/{itemId}` | owner, grader, A | Body `{ points, feedback?, reason? }`. Saved per question, so grading can stop and continue later. `400` `GRADE_POINTS_INVALID` outside 0..max; `409` `ATTEMPT_NOT_SUBMITTED`; `400` `REASON_REQUIRED` when changing a score after results are visible. Returns the attempt's new totals. |
| POST | `/api/teacher/exams/{id}/results` | owner, A | Body `{ action: "release" \| "hide" \| "schedule", release_at?, visibility? }`. `409` `RESULT_EXAM_STILL_OPEN` while the exam is running. |
| GET | `/api/teacher/exams/{id}/readiness` | T*, A | Counts (assigned, ready, needs fix, not checked) and the latest device check of each assigned student. |

Result publication: `result_visibility` is `total` (total score only) or `per_item` (score per
question and the teacher's comment, never the correct answers). Students see nothing until the exam is
over and the results are released or the scheduled time has passed. The multiple-choice score is
available as soon as the attempt is submitted; while an answered essay is ungraded the total is
labelled provisional (`is_final: false`), and final once every answered essay has a grade.

### Not built

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/teacher/exams/{id}/report` | Score table, statistics, item analysis. |
| GET | `/api/teacher/exams/{id}/export` | CSV / XLSX download. |

### POST `/api/teacher/attempts/{id}/unlock-code`

Response `201`:

```json
{ "data": { "code": "483920", "expires_at": "…", "unlocks_used": 1, "max_unlocks": 3 } }
```

The code is shown once and cannot be fetched again. Issuing again revokes the earlier code.
Errors: `409` with reason `ATTEMPT_NOT_LOCKED` or `UNLOCK_LIMIT_REACHED`, `403` (not a proctor of this exam, or the policy is `admin_only`), `404` (not staff of this exam).

## 5. Academic Admin

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/admin/dashboard` | Exams today and their counts: assigned, started, locked, suspended, submitted. |
| GET, POST | `/api/admin/users` | List / create a teacher or student. |
| PATCH | `/api/admin/users/{id}` | Change role, deactivate, reset password. |
| POST | `/api/admin/users/{id}/reset-password` | New temporary password, returned once; forces a change at next sign-in. |
| GET | `/api/admin/users/import/template` | Excel roster template. |
| POST | `/api/admin/users/import/validate` | Multipart `.xlsx`. Dry run: row errors and the valid rows. Writes nothing. |
| POST | `/api/admin/users/import/commit` | JSON `{ academic_year, rows }`, at most 50 rows per call; the page sends batches in turn. Re-sending is safe. |
| GET, POST, PATCH | `/api/admin/classrooms[/{id}]` | Manage classrooms and membership. |
| GET, POST, PATCH | `/api/admin/subjects[/{id}]` | Manage subjects. |
| GET, PUT | `/api/admin/settings/exam-policy` | Default unlock policy for new exams. **Built.** |
| POST | `/api/admin/exams/{id}/review` | `{ decision: "approve", note? }` or `{ decision: "return", note }` (reason required). Only while `pending_approval`; otherwise `409`. **Built.** |
| GET, PUT | `/api/admin/exams/{id}/policy` | Per-exam policy: `max_unlocks` (0–3), `unlock_code_ttl_seconds`, `unlock_issuers`, `require_fullscreen`, `heartbeat_gap_action`, `heartbeat_gap_seconds`. **Built.** |
| POST | `/api/admin/attempts/{id}/reinstate` | Body `{ reason }`. Suspended → in progress. **Built.** |
| POST | `/api/admin/attempts/{id}/extend` | Body `{ minutes (1–180), reason }`. **Built.** |
| POST | `/api/admin/attempts/{id}/finalize` | Body `{ reason }`. Accept a suspended attempt as submitted with its saved answers. **Built.** |
| POST | `/api/admin/exams/{id}/cancel` | Body `{ reason }`. Emergency cancellation of an approved or closed exam; nothing is deleted. **Built.** |
| GET | `/api/admin/audit-logs` | Filter by actor, action, entity, time range; cursor paging. |
| GET | `/api/admin/audit-logs/export` | CSV. |

Admins can also call every teacher endpoint.

A policy change applies to violations that happen after it. It does not alter an attempt's existing
`unlock_count` or status.

## 6. Rate limits

Limits are per authenticated user, not per IP, because a school shares one public address.

| Endpoint | Limit |
|---|---|
| `login` | 10 per identifier per 5 min; Turnstile required |
| `sync` | 60 per minute |
| `violations` | 30 per minute (duplicates are free) |
| `unlock` | 5 wrong tries per code, enforced in the database |
| `unlock-code` | 20 per teacher per minute |
| `export` | 10 per user per 10 min |
