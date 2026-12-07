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
| GET | `/api/student/exams` | S | Exams assigned to the student's classrooms: `id, title, subject, opens_at, closes_at, duration_minutes, attempt_status`. |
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

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET, POST | `/api/teacher/questions` | T, A | List (filter by subject, type, tag, text; cursor paging) / create. |
| GET, PATCH, DELETE | `/api/teacher/questions/{id}` | owner, A | Read with key / update / archive. |
| POST | `/api/teacher/questions/media` | T, A | Returns a signed upload URL for an image (type and size checked). |
| POST | `/api/teacher/questions/import` | T, A | Multipart CSV/XLSX. Dry run: returns `job_id`, counts and per-row errors. Writes nothing to the bank. |
| POST | `/api/teacher/questions/import/{jobId}/commit` | uploader, A | Inserts all valid rows in one transaction. |
| GET | `/api/teacher/questions/import/template` | T, A | Download the import template. |
| GET, POST | `/api/teacher/exams` | T, A | List / create draft. |
| GET, PATCH, DELETE | `/api/teacher/exams/{id}` | owner, A | Edit schedule and settings while `draft`. |
| PUT | `/api/teacher/exams/{id}/items` | owner, A | Set the ordered question list and points. |
| PUT | `/api/teacher/exams/{id}/classrooms` | owner, A | Assign classrooms. |
| PUT | `/api/teacher/exams/{id}/staff` | owner, A | Assign proctors and graders. |
| POST | `/api/teacher/exams/{id}/publish` | owner, A | Validate and snapshot. |
| POST | `/api/teacher/exams/{id}/close` | owner, A | Close early; open attempts are finalized. |
| GET | `/api/teacher/exams/{id}/monitor` | T*, A | Live table: student, status, last seen, unlocks used, violation count, answered count. Polled every 5 s. |
| GET | `/api/teacher/attempts/{id}/events` | T*, A | Event history for one attempt. |
| POST | `/api/teacher/attempts/{id}/unlock-code` | T* or A, per policy | Issue a one-time code. |
| GET | `/api/teacher/exams/{id}/grading` | grader, A | Essay items with progress counts. |
| GET | `/api/teacher/exams/{id}/grading/items/{itemId}` | grader, A | Answers for one item with rubric; student names hidden unless `?reveal=1` (audit-logged). |
| PUT | `/api/teacher/grading/{attemptId}/{itemId}` | grader, A | Body `{ points, feedback }`. |
| POST | `/api/teacher/exams/{id}/release` | owner, A | Release results to students. |
| GET | `/api/teacher/exams/{id}/report` | T*, A | Score table, statistics, item analysis. |
| GET | `/api/teacher/exams/{id}/export?format=csv\|xlsx&kind=scores\|answers\|violations` | T*, A | File download; audit-logged. |

### POST `/api/teacher/attempts/{id}/unlock-code`

Response `201`:

```json
{ "data": { "code": "483920", "expires_at": "…", "unlocks_used": 1, "max_unlocks": 3 } }
```

The code is shown once and cannot be fetched again. Issuing again revokes the earlier code.
Errors: `409 INVALID_STATE` (attempt not locked), `403 FORBIDDEN` (policy is `admin_only`).

### Import file format (questions)

| Column | Required | Notes |
|---|---|---|
| `subject_code` | yes | Must exist |
| `type` | yes | `mcq` or `essay` |
| `stem` | yes | |
| `option_1` … `option_6` | mcq: at least 2 | |
| `correct` | mcq | Option number(s), e.g. `2` or `1,3` |
| `points` | no | Default 1 |
| `difficulty` | no | 1–5 |
| `tags` | no | Separated by `;` |
| `model_answer`, `rubric` | essay, optional | |

Limits: 5 MB, 2,000 rows. Cells starting with `=`, `+`, `-` or `@` are treated as text on import and
prefixed with `'` on export.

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
| GET, PUT | `/api/admin/settings/exam-policy` | Default unlock policy for new exams. |
| GET, PUT | `/api/admin/exams/{id}/policy` | Per-exam policy: `max_unlocks` (0–3), `unlock_code_ttl_seconds`, `unlock_issuers`, `require_fullscreen`, `heartbeat_gap_action`. |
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
