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

## 3. Student — exam runtime

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/api/student/exams` | S | **Built.** Approved exams for the student's classrooms: `{ server_now, items: [{ id, title, subject_name, opens_at, closes_at, duration_minutes, item_count }] }`. `attempt_status` is added on Day 3. The other rows of this table are Day 3–4. |
| POST | `/api/student/exams/{examId}/attempt` | S | Start or resume. Idempotent. |
| GET | `/api/student/attempts/{id}` | S | Paper, saved answers and state. |
| POST | `/api/student/attempts/{id}/sync` | S | Autosave + heartbeat. |
| POST | `/api/student/attempts/{id}/violations` | S | Report a detected event. |
| POST | `/api/student/attempts/{id}/unlock` | S | Redeem a teacher-issued code. |
| POST | `/api/student/attempts/{id}/submit` | S | Final submission. Idempotent. |
| GET | `/api/student/attempts/{id}/result` | S | Scores, after release. |

### POST `/api/student/exams/{examId}/attempt`

Response `200`:

```json
{ "data": {
    "attempt_id": "uuid", "session_id": "uuid", "status": "in_progress",
    "started_at": "…", "deadline_at": "…", "server_now": "…", "resumed": false
} }
```

Errors: `EXAM_NOT_OPEN`, `FORBIDDEN` (not assigned), `ATTEMPT_SUBMITTED`.
A second call returns the same attempt with a new `session_id`; the older tab's next write gets
`SESSION_SUPERSEDED`.

### GET `/api/student/attempts/{id}`

```json
{ "data": {
    "status": "in_progress", "deadline_at": "…", "server_now": "…",
    "unlocks_used": 1, "max_unlocks": 3,
    "policy": { "require_fullscreen": true },
    "items": [
      { "id": "uuid", "type": "mcq", "points": 1,
        "stem": "…", "image_url": "signed-url-or-null",
        "options": [ { "id": "uuid", "body": "…" } ] },
      { "id": "uuid", "type": "essay", "points": 10, "stem": "…" }
    ],
    "answers": [
      { "item_id": "uuid", "selected_option_ids": ["uuid"], "essay_text": null, "client_seq": 4 }
    ]
} }
```

The response type has no field for correctness, rubric or model answer. A contract test asserts that
the serialized response contains no key material. When `status` is `locked` or `suspended`, `items`
is omitted, so the paper is not readable while locked.

### POST `/api/student/attempts/{id}/sync`

Request:

```json
{ "session_id": "uuid",
  "answers": [
    { "item_id": "uuid", "selected_option_ids": ["uuid"], "client_seq": 5 },
    { "item_id": "uuid", "essay_text": "…", "client_seq": 12 }
  ] }
```

`answers` may be empty (pure heartbeat). Maximum 100 answers and 256 KB per request.

Response `200`:

```json
{ "data": { "status": "in_progress", "server_now": "…", "deadline_at": "…",
            "accepted": [ { "item_id": "uuid", "client_seq": 5 } ] } }
```

- An answer whose `client_seq` is not greater than the stored one is ignored and still reported as
  accepted with the stored sequence. Retries are therefore safe.
- `423 ATTEMPT_LOCKED` / `ATTEMPT_SUSPENDED`: nothing is written. The client keeps the answers queued
  and shows the lock screen.
- `409 ATTEMPT_EXPIRED`: the attempt has been finalized with what was already saved.

### POST `/api/student/attempts/{id}/violations`

Request:

```json
{ "session_id": "uuid", "type": "tab_hidden", "client_event_id": "uuid",
  "detail": { "client_time": "…" } }
```

`type` ∈ `tab_hidden | window_blur | fullscreen_exit`. Response `200`:

```json
{ "data": { "status": "locked", "unlocks_used": 1, "max_unlocks": 3 } }
```

`status` is `suspended` when no unlocks remain. Sent with `fetch(..., { keepalive: true })` so it
survives the page being hidden. The event time recorded is the server's.

### POST `/api/student/attempts/{id}/unlock`

Request `{ "code": "483920" }`. Response `200`:

```json
{ "data": { "status": "in_progress", "session_id": "uuid", "unlocks_used": 2,
            "max_unlocks": 3, "server_now": "…", "deadline_at": "…" } }
```

Errors: `422 UNLOCK_CODE_INVALID` with `tries_left`, `409 INVALID_STATE` (not locked),
`423 ATTEMPT_SUSPENDED`.

### POST `/api/student/attempts/{id}/submit`

Request `{ "idempotency_key": "uuid" }`. The client first flushes its queue through `sync`.
Response `200`: `{ "data": { "status": "submitted", "submitted_at": "…" } }`.
Repeating the call, with the same or a different key, returns the same body. No score is returned.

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

### Planned (Day 3–4)

| Method | Path | Role | Purpose |
|---|---|---|---|
| PUT | `/api/teacher/exams/{id}/staff` | owner, A | Assign proctors and graders. |
| POST | `/api/teacher/exams/{id}/close` | owner, A | Close early; open attempts are finalized. |
| GET | `/api/teacher/exams/{id}/monitor` | T*, A | Live table: student, status, last seen, unlocks used, violation count, answered count. Polled every 5 s. |
| GET | `/api/teacher/attempts/{id}/events` | T*, A | Event history for one attempt. |
| POST | `/api/teacher/attempts/{id}/unlock-code` | T* or A, per policy | Issue a one-time code. |
| GET | `/api/teacher/exams/{id}/grading` | grader, A | Essay answers ordered by classroom, then student; names shown; progress counts. |
| PUT | `/api/teacher/grading/{attemptId}/{itemId}` | grader, A | Body `{ points, feedback }`; can be saved and continued later. |
| POST | `/api/teacher/exams/{id}/release` | owner, A | Release results to students. |
| GET | `/api/teacher/exams/{id}/report` | T*, A | Score table, statistics, item analysis. |
| GET | `/api/teacher/exams/{id}/export?format=csv\|xlsx&kind=scores\|answers\|violations` | T*, A | File download; audit-logged. |

Result publication (settings stored on Day 2, screens on Day 4): `result_visibility` is `total`
(total score only) or `per_item` (score per question, never the correct answers);
`results_release_at` hides results until that time, or until staff release them when empty; while any
essay is ungraded the result is labelled as not final.

### POST `/api/teacher/attempts/{id}/unlock-code`

Response `201`:

```json
{ "data": { "code": "483920", "expires_at": "…", "unlocks_used": 1, "max_unlocks": 3 } }
```

The code is shown once and cannot be fetched again. Issuing again revokes the earlier code.
Errors: `409 INVALID_STATE` (attempt not locked), `403 FORBIDDEN` (policy is `admin_only`).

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
| POST | `/api/admin/attempts/{id}/reinstate` | Body `{ reason }`. Suspended → in progress. |
| POST | `/api/admin/attempts/{id}/extend` | Body `{ seconds, reason }`. |
| POST | `/api/admin/attempts/{id}/finalize` | Body `{ reason }`. Accept a suspended attempt as submitted with its saved answers. |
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
