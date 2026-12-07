# 02 — Database Schema

Status: sections 3.1–3.3, 3.5 and the Day 1–2 parts of sections 4–5 describe what is **built and
tested** (`supabase/migrations/0001`–`0008`, which are the source of truth). Storage buckets
(section 6) are still planned.

Conventions: `uuid` primary keys (`gen_random_uuid()`), `timestamptz` everywhere, `text` + `CHECK`
instead of enum types (easier to migrate), RLS enabled on every table, default deny.

## 1. Entity overview

```
auth.users ─1:1─ profiles ──< classroom_students >── classrooms
                    │                                    │
                    │                              exam_classrooms
                    │                                    │
 subjects ──< questions ──< question_options        exams ─1:1─ exam_policies
                 │  └─1:1─ question_keys              │  └──< exam_staff
                 │                                    │
                 │                                    ├──< exam_questions (working copy)
                 │                                    └──< exam_versions (one per submission)
                 └─(snapshot at submit)───────►            └──< exam_items ─1:1─ exam_item_keys
                                                      │
 profiles(student) ──< attempts >── exams             │
                          ├─1:1─ attempt_presence     │
                          ├──< attempt_answers >──────┘
                          │        └─1:1─ essay_grades
                          ├──< attempt_events
                          └──< unlock_codes
 audit_logs   system_settings
```

## 2. Migration order

| File | Contents | State |
|---|---|---|
| `0001_extensions_and_helpers.sql` | `pgcrypto`, `app` schema, default privileges revoked, request helpers | applied |
| `0002_audit.sql` | `audit_logs`, append-only triggers, `app.audit`, row-change trigger | applied |
| `0003_identity.sql` | `profiles`, `classrooms`, `classroom_students`, `subjects`, role helpers, RLS, access-token hook, login throttling | applied |
| `0004_question_bank.sql` | `questions`, `question_options`, `question_keys`, `save_question`, `import_questions`, `archive_question` | applied |
| `0005_exams.sql` | `system_settings`, `exams`, `exam_policies`, `exam_staff`, `exam_classrooms`, `exam_questions`, `exam_versions`, `exam_items`, `exam_item_keys`, the exam and approval functions, `student_exam_list` | applied |
| `0006_attempts.sql` | `attempts`, `attempt_answers`, `attempt_events`, `unlock_codes`; immutability triggers on frozen papers; all student runtime functions; unlock, reinstate, extend, close, cancel, staff assignment, monitor | applied |
| `0007_cron.sql` | `pg_cron` job running `finalize_expired_attempts` every minute | applied |
| `0008_grading_results_devices.sql` | Re-entry rule in `start_attempt`; event-storage caps; `essay_grades` and grading functions; result publication and `get_my_result`; `device_checks`, `record_device_check`, `device_readiness`; `classroom_students.seat_no`; `attempts.reentry_free` | applied |

Every migration enables RLS and writes the policies and grants for its own tables, so no table exists
without them even between migrations. New objects in `public` get no Data API grants by default.

## 3. Tables

### 3.1 Identity

```sql
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  role          text not null check (role in ('academic_admin','teacher','student')),
  full_name     text not null,
  student_code  text unique,                 -- students only
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);

create table public.classrooms (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,               -- e.g. "M.4/2"
  grade_level   text not null,
  academic_year int  not null,
  unique (name, academic_year)
);

create table public.classroom_students (
  classroom_id  uuid not null references public.classrooms(id) on delete cascade,
  student_id    uuid not null references public.profiles(id)   on delete cascade,
  primary key (classroom_id, student_id)
);
create index on public.classroom_students (student_id);
```

As built, `profiles` also has `email` (the sign-in address, synthetic for students) and
`must_change_password`; `subjects` lives in this migration and has `is_active`.

`role` is copied into the JWT as the `user_role` claim by a Supabase **custom access token hook**, and
the app server uses the claim only for early redirects. **Authorization reads `profiles` directly**
(`app.user_role()`), so deactivating an account or changing a role applies to the very next
statement, not at the next token refresh. Nothing reads `user_metadata`, which users can edit.

### 3.2 Question bank (built — `0004_question_bank.sql`)

| Table | Columns | Notes |
|---|---|---|
| `questions` | `id`, `subject_id`, `owner_id`, `type` (`mcq` / `essay`), `stem` (1–10,000 chars), `points` (0 < p ≤ 100), `difficulty` (1–5, optional), `tags text[]`, `is_archived`, `revision`, timestamps | `revision` increases on every edit. Stems are **plain text**; they are rendered as text, so no HTML sanitizer is needed. |
| `question_options` | `id`, `question_id`, `body` (1–2,000 chars), `position` | 2–6 options per MCQ. Replaced as a set on edit. |
| `question_keys` | `question_id` (PK), `correct_option_id`, `model_answer`, `rubric` | Secrets are in their own table so that no query on questions or options can leak them. **One** correct option per MCQ in this release. |

Staff may `SELECT` all three; nobody may write them directly. Writes go through:

| Function | Caller | Behaviour |
|---|---|---|
| `save_question(p_id, p_question jsonb)` | owner, admin | Create (`p_id` null) or replace. Validates type, stem, points, 2–6 non-empty options, exactly one correct option, no options on an essay. Archived questions cannot be edited. |
| `import_questions(p_subject_id, p_questions jsonb)` | staff | 1–200 questions in one transaction with the same validation; one invalid question rolls back all of them. |
| `archive_question(p_id, p_archived)` | owner, admin | Soft delete / restore. Frozen exam versions are unaffected. |

Validation failures raise SQLSTATE `22023` with a reason code as the message (for example
`QUESTION_ANSWER_COUNT`); the API passes it to the client as `error.details.reason`.

Not built: images on questions (no storage bucket yet), spreadsheet question import, `import_jobs`.

### 3.3 Exams, approval and versions (built — `0005_exams.sql`)

| Table | Columns | Notes |
|---|---|---|
| `system_settings` | one row: the default unlock policy | Copied into `exam_policies` when an exam is created. |
| `exams` | `id`, `subject_id`, `title`, `instructions`, `created_by`, `status`, `opens_at`, `closes_at`, `duration_minutes`, `shuffle_questions`, `shuffle_options`, `result_visibility` (`total` / `per_item`), `results_release_at`, `results_released_at`, `approved_version_id`, timestamps | Schedule columns are nullable while drafting and required at submission. |
| `exam_policies` | `exam_id` (PK), `max_unlocks` (0–3), `unlock_code_ttl_seconds` (60–900), `unlock_issuers` (`exam_staff` / `admin_only`), `require_fullscreen`, `heartbeat_gap_action` (`flag` / `lock`), `heartbeat_gap_seconds` (30–600) | Written by Academic Admin only. The `CHECK` caps `max_unlocks` at 3 for everyone. |
| `exam_staff` | `exam_id`, `teacher_id`, `duty` (`owner` / `proctor` / `grader`) | The creator is inserted as `owner`. Assigning proctors and graders is Day 3–4. |
| `exam_classrooms` | `exam_id`, `classroom_id` | |
| `exam_questions` | `exam_id`, `question_id`, `position`, `points` | **Working copy** of the paper: references to bank questions. Editable only in `draft` / `returned`. |
| `exam_versions` | `id`, `exam_id`, `version_no`, `status` (`pending` / `approved` / `returned` / `withdrawn` / `superseded`), `settings jsonb`, `item_count`, `total_points`, `submitted_by/at`, `reviewed_by/at`, `review_note` | One row per submission. Never edited apart from its review fields; never deleted. |
| `exam_items` | `id`, `exam_version_id`, `source_question_id`, `position`, `type`, `points`, `content jsonb` | Frozen paper of one version. `content` is `{ stem, options: [{ id, body }] }` with **new** option ids; it holds no key data. |
| `exam_item_keys` | `exam_item_id` (PK), `correct_option_id`, `model_answer`, `rubric` | Key of the frozen item, pointing at the frozen option id. |

Exam status:

```
draft ──submit──► pending_approval ──approve──► approved ──► closed (Day 3)
  ▲                    │   └──────return (reason)──► returned ──submit──► pending_approval
  └────── reopen ──────┴──────────── reopen (approval withdrawn) ◄── approved
```

- The working copy can be edited only in `draft` and `returned`. To change an exam that is waiting
  or approved, the owner (or an admin) calls `reopen_exam`: the version becomes `withdrawn`, the exam
  returns to `draft`, students no longer see it, and it must be submitted and approved again.
- Each `submit_exam` creates the next `version_no` and copies the paper, so what the admin approves
  is exactly what students will sit, and later edits to the bank do not change it.
- Day 3 must refuse `reopen_exam` once any attempt exists for the approved version.

| Function | Caller | Behaviour |
|---|---|---|
| `save_exam(p_id, p_exam jsonb)` | owner, admin | Create a draft (with its policy and owner row) or update details, schedule and result settings. |
| `set_exam_questions(p_exam_id, p_items jsonb)` | owner, admin | Replace the ordered paper (≤ 300, no duplicates, no archived or unknown questions). |
| `set_exam_classrooms(p_exam_id, p_classroom_ids)` | owner, admin | Replace the assigned classrooms. |
| `submit_exam(p_exam_id)` | owner, admin | Requires questions, classrooms, a schedule that ends in the future and fits the duration, no archived question, a key for every MCQ. Snapshots into a new version; status `pending_approval`. |
| `review_exam(p_exam_id, p_decision, p_note)` | **admin only** | `approve` or `return`; returning requires a reason of at least 3 characters. Only for `pending_approval`. |
| `reopen_exam(p_exam_id)` | owner, admin | See above. |
| `archive_exam(p_exam_id)` | owner, admin | Hides a draft or returned exam. |
| `set_exam_policy`, `set_default_exam_policy` | **admin only** | Validated ranges; audit-logged. |
| `student_exam_list()` | student | Approved exams for the caller's classrooms: id, title, subject name, times, duration, item count, server time. No paper content. |

Another teacher's exam is reported as not found (`P0002`), not as forbidden. State conflicts raise
`55000` with a reason code (`EXAM_NOT_EDITABLE`, `EXAM_NOT_PENDING`, `EXAM_NOT_REOPENABLE`).
Every function writes `audit_logs`.

### 3.4 Attempts and exam runtime (built — `0006_attempts.sql`)

| Table | Columns | Notes |
|---|---|---|
| `attempts` | `id`, `exam_id`, `exam_version_id`, `student_id`, `status`, `session_id`, `started_at`, `deadline_at`, `last_seen_at`, `unlock_count` (0–3), `violation_count`, `submitted_at`, `submit_reason` (`student` / `timeout` / `exam_closed` / `admin`), `submit_key`, `auto_score` | One per student per exam (`UNIQUE`). Always points at the version that was approved when the student started. |
| `attempt_answers` | `attempt_id`, `exam_item_id`, `selected_option_id`, `essay_text`, `client_seq`, `saved_at`, `auto_points` | Upserted by `sync_attempt` only when the incoming `client_seq` is higher. Never deleted or cleared by lock, suspension, expiry, close or cancel. |
| `attempt_events` | `id`, `attempt_id`, `type`, `detail`, `client_event_id`, `actor_id`, `ip`, `user_agent`, `created_at` | Append-only for every role including the owner (trigger). `UNIQUE (attempt_id, client_event_id)` makes reports idempotent. |
| `unlock_codes` | `attempt_id`, `exam_id`, `student_id`, `code_hash`, `issued_by`, `issued_at`, `expires_at`, `used_at`, `revoked_at`, `failed_tries` | SHA-256 of `attempt_id:code`. No API role can read this table at all. |

Attempt status:

```
            violation, unlocks left            code redeemed (unlock_count + 1)
in_progress ─────────────────────────► locked ───────────────────────────────► in_progress
     │        violation, none left        │
     ├────────────────────────────────► suspended ──reinstate (admin, reason)──► in_progress
     │                                    └──finalize (admin, reason)──────────► submitted
     ├── submit / deadline / exam closed ─► submitted          (also from locked)
     └── emergency cancel (admin) ────────► cancelled          (also from locked, suspended)
```

Rules, all enforced inside the functions:

- **Time**: `deadline_at = least(started_at + duration, exam.closes_at)`, set by the server. Every
  student function first checks `now() >= deadline_at` and, if so, submits the attempt with what was
  saved before doing anything else. The timer keeps running while locked. Nothing sent by the browser
  can move the deadline; only `extend_attempt` (admin, reason) can, and it writes a `time_extended`
  event and an audit entry with the old and new deadline.
- **One session**: entering an attempt again rotates `session_id`. A request with an old id is refused
  with `SESSION_REPLACED` and a `session_takeover` event is recorded.
- **Lock**: `tab_hidden` and `window_blur` always lock; `fullscreen_exit` locks when the policy
  requires fullscreen, otherwise it is only recorded. A locked attempt accepts no answers and
  `get_attempt_paper` returns no questions.
- **Unlock**: `max_unlocks` (0–3) successful unlocks per attempt. The violation after the last one
  suspends. Reinstatement does not reset the count, so the next violation suspends again.
- **Re-entry** (`0008`): calling `start_attempt` on an attempt that is `in_progress` — a refresh, a
  closed and reopened browser, or another device — is a violation decided by the server: one
  `page_reentry` event, `violation_count + 1`, then locked or suspended exactly like a reported
  violation. It does not depend on the page reporting anything. Exceptions: the first 5 seconds after
  the attempt was created (a double call while starting), and the single entry after an admin
  reinstatement (`attempts.reentry_free`), which is how the student gets back in. A dropped
  connection never calls `start_attempt`, so it is not a violation.
- **Event storage caps** (`0008`): `session_takeover`, `unlock_failed`, `heartbeat_gap` and `resumed`
  are stored at most 200 times per attempt, and a non-locking violation type likewise. The cap limits
  storage only; a consequence (lock, suspend, refusal) never depends on whether the row was stored.
- **Immutability**: `exam_items` and `exam_item_keys` can never be updated or deleted, by anyone.
  `exam_versions` rows cannot be deleted, and cannot be updated once an attempt uses them. An exam
  with attempts cannot be withdrawn (`reopen_exam` → `EXAM_HAS_ATTEMPTS`), edited, archived or
  deleted; only `close_exam` and `cancel_exam` may change its status.

### 3.5 Audit

```sql
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  actor_role  text,
  action      text not null,        -- e.g. 'exam.publish', 'unlock_code.issue', 'attempt.reinstate'
  entity_type text not null,
  entity_id   text,
  detail      jsonb not null default '{}',
  ip          inet,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index on public.audit_logs (created_at desc);
create index on public.audit_logs (entity_type, entity_id);
create index on public.audit_logs (actor_id, created_at desc);
```

`audit_logs` and `attempt_events` are append-only: no `UPDATE`/`DELETE` grant to any API role, plus a
trigger that raises on update or delete. Rows are written inside the same RPC transaction as the
action they describe, so an action cannot succeed without its log entry.

## 4. Row Level Security

Helpers (in schema `app`, `STABLE`):

- `app.user_role()` → role of the caller's active profile (null if missing or deactivated)
- `app.is_admin()`, `app.is_staff()`
- `app.can_view_exam(exam_id)` → the caller is an admin, the creator, or has a row in `exam_staff`
- `app.can_view_version(version_id)` → the same test through the version's exam

| Table | student | teacher | academic_admin |
|---|---|---|---|
| `profiles` | own row (read) | own row and all student profiles (read) | all; no delete, accounts are deactivated |
| `classrooms`, `classroom_students` | own membership (read) | read | all |
| `subjects` | read | read | all |
| `questions`, `question_options` | **none** | read all; write own through functions | read; write through functions |
| `question_keys` | **none** | read | read |
| `exams`, `exam_questions`, `exam_versions` | **none** (via RPC only) | read own / staffed; write own through functions while `draft` or `returned` | read all; write through functions |
| `exam_policies`, `system_settings` | none | read | read; write through admin-only functions |
| `exam_staff`, `exam_classrooms` | none | read own / staffed | read all |
| `exam_items` | **none** (via RPC only) | read if exam staff | read |
| `exam_item_keys` | **none** | read if exam staff | read |
| `attempts`, `attempt_answers`, `attempt_events` | **none** (via RPC only, not even their own rows) | read if exam staff | read |
| `unlock_codes` | none | none (via RPC only) | none (via RPC only) |

No API role holds `INSERT`, `UPDATE`, `DELETE` or `TRUNCATE` on the four runtime tables either.
| `essay_grades` | none | read if exam staff; write via RPC | read |
| `audit_logs` | none | none | read |

Students have no direct table access to anything exam-related. Everything they see comes back from a
function that picks its columns explicitly.

For the question-bank and exam tables no API role holds `INSERT`, `UPDATE`, `DELETE` or `TRUNCATE`
at all: staff read through RLS and write only through the functions in section 3. This is checked by
`tests/db/exam-rls.test.ts`.

## 5. RPC functions

All are `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM public, anon`, `GRANT EXECUTE TO
authenticated`. Each begins by checking `auth.uid()` and the caller's role from `profiles`, and takes
`SELECT … FOR UPDATE` on the attempt row before reading state.

### Student (built)

They return `{ ok, reason?, status, server_now, deadline_at, unlocks_used, max_unlocks, … }` instead
of raising for expected refusals, so that events recorded on the way are committed. An attempt that is
not the caller's is `P0002` (not found).

| Function | Behaviour |
|---|---|
| `start_attempt(exam_id, device)` | Exam must be `approved`, inside its window, and assigned to one of the student's classrooms; the exam row is share-locked so a start cannot slip past `close_exam`. `INSERT … ON CONFLICT DO NOTHING`, so parallel calls create one attempt. On re-entry: applies the re-entry rule above, rotates `session_id`, records `resumed`. |
| `get_attempt_paper(attempt_id, session_id)` | While `in_progress`: items and options in a per-attempt stable shuffled order, plus saved answers. In any other status: state only. Never reads `exam_item_keys`. |
| `sync_attempt(attempt_id, session_id, answers)` | Autosave and heartbeat. Validates that each item is on this paper and each option belongs to its item; upserts where `client_seq` is higher; reports accepted sequence numbers (a resend is acknowledged again). Records a `heartbeat_gap` when the silence exceeded the policy, and locks if the policy says so. |
| `report_violation(attempt_id, session_id, type, client_event_id, detail)` | Records the event once; then `locked`, or `suspended` when no unlock is left. Checks the heartbeat gap first, so a report cannot erase a period of silence. |
| `redeem_unlock_code(attempt_id, code)` | Only while `locked`. Checks the latest live code of this attempt; a wrong code counts a failed try (dead after 5). Success: code used, `unlock_count + 1`, `in_progress`, new `session_id`. |
| `submit_attempt(attempt_id, idempotency_key)` | From `in_progress` or `locked`. Grades multiple choice into `auto_points` / `auto_score`. A repeat returns the same outcome. Returns no score. |
| `student_exam_list()` | Schedule with the student's own attempt id and status, and `result_available`. |
| `get_my_result(exam_id)` | The caller's own result. `{ available: false, why: NOT_SUBMITTED \| NOT_RELEASED, release_at }` until the exam is over and results are released; then total, `is_final`, multiple-choice and essay parts, and — only when the exam's setting is `per_item` — points per question with the teacher's comment. Never an option, a key, a model answer or a rubric. |
| `record_device_check(exam_id, result)` | Stores one device check for the caller (last 20 kept). `exam_id` is optional; when given, the exam must be assigned to the student. |

### Staff (built)

| Function | Caller | Behaviour |
|---|---|---|
| `set_exam_staff(exam_id, staff)` | owner, admin | Assign proctors and graders. |
| `issue_unlock_code(attempt_id)` | owner or proctor of the exam, or admin; admin only when the policy says `admin_only` | Attempt must be `locked` with unlocks left. Revokes any live code; returns the 6-digit code once. |
| `reinstate_attempt(attempt_id, reason)` | admin | `suspended` → `in_progress`. Refused when the student's time is over. |
| `extend_attempt(attempt_id, minutes, reason)` | admin | 1–180 minutes for one student; counted from now if the deadline already passed. |
| `finalize_suspended_attempt(attempt_id, reason)` | admin | Accept a suspended attempt as submitted with its saved answers. |
| `close_exam(exam_id)` | owner, admin | `approved` → `closed`; open attempts are submitted. |
| `cancel_exam(exam_id, reason)` | admin | Emergency: exam and unfinished attempts → `cancelled`. Nothing is deleted. |
| `exam_monitor(exam_id)` | exam staff, admin | One row per assigned student with status, last seen, counts. |
| `staff_directory()` | staff | Names of active teachers and admins. |
| `grading_overview(exam_id)` | owner, grader, admin | Exam info, essay items with model answer and rubric, and one row per assigned student ordered by classroom, seat number, student code, with grading state (`not_submitted`, `nothing_to_grade`, `pending`, `partial`, `done`) and scores. |
| `grading_attempt(attempt_id)` | owner, grader, admin | One student's essay answers with current points and comments. |
| `grade_essay(attempt_id, item_id, points, feedback, reason)` | owner, grader, admin | Attempt must be submitted and the item answered. Points 0 to the item's maximum, two decimals. Changing a score after results are visible needs a reason. Audit `grade.essay` with old and new value. |
| `set_result_publication(exam_id, action, release_at, visibility)` | owner, admin | `release`, `hide` or `schedule`. Refused while the exam is still running (`RESULT_EXAM_STILL_OPEN`); a scheduled time must be in the future and not before the exam closes. Audit-logged. |
| `device_readiness(exam_id)` | exam staff, admin | Latest device check of every assigned student: `ready`, `needs_fix` or `not_checked`, with browser, system, fullscreen and connection results. |
| `finalize_expired_attempts()` | `pg_cron` only | Backstop: submits attempts past their deadline that nobody touched. |

Every state-changing function writes `attempt_events` and, for staff actions, `audit_logs` in the same
transaction.

### Grading, results and device checks (built — `0008`)

| Table | Columns | Notes |
|---|---|---|
| `essay_grades` | `attempt_id`, `exam_item_id`, `points numeric(6,2)`, `feedback` (≤ 2000), `graded_by`, `graded_at` | One row per graded essay answer. Staff of the exam can read; nobody writes except `grade_essay`. Students have no access. |
| `device_checks` | `student_id`, `exam_id`, `browser`, `os`, `device_type`, `user_agent`, `screen`, `fullscreen_ok`, `visibility_ok`, `storage_ok`, `connection_ok`, `latency_ms`, `clock_skew_seconds`, `ready` (generated), `created_at` | Browser, system and device type are derived on the server from the request's User-Agent, not taken from the page. `ready` = leave-detection, storage and connection all pass and the device is not a phone. |

Scores are computed, not stored twice: `app.attempt_scores(exam_id)` adds `auto_score` and the essay
grades. An essay left blank counts 0 and needs no grading. `is_final` is true when every answered
essay has a grade. "The exam is over" (`app.exam_over`) means closed, or past its closing time, with
no attempt still able to continue; results are visible to students only when the exam is over **and**
they were released or their scheduled time has passed.

## 6. Storage buckets (all private) — planned, none created yet

| Bucket | Content | Access |
|---|---|---|
| `question-media` | Images in questions | Staff upload; students get signed URLs (TTL ≤ exam duration) created on the server |
| `imports` | Uploaded CSV/XLSX | Uploader and admin |
| `exports` | Generated reports | Signed URL to the requester, 10-minute TTL |
