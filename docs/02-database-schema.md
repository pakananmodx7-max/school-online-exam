# 02 — Database Schema

Status: sections 3.1–3.3, 3.5 and the Day 1–2 parts of sections 4–5 describe what is **built and
tested** (`supabase/migrations/0001`–`0005`, which are the source of truth). Section 3.4 and the
attempt functions are still **draft DDL** for Day 3.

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
| `0006_attempts.sql` | `attempts`, `attempt_presence`, `attempt_answers`, `attempt_events`, `unlock_codes`, `essay_grades` | Day 3 |
| `0007_rpc_student.sql` | `start_attempt`, `get_attempt_paper`, `sync_attempt`, `report_violation`, `redeem_unlock_code`, `submit_attempt` | Day 3 |
| `0008_rpc_staff.sql` | `issue_unlock_code`, `grade_essay`, `release_results`, `reinstate_attempt`, `extend_attempt`, monitor and report functions | Day 3–4 |
| `0009_cron.sql` | `finalize_expired_attempts` schedule | Day 3 |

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

### 3.4 Attempts

```sql
create table public.attempts (
  id               uuid primary key default gen_random_uuid(),
  exam_id          uuid not null references public.exams(id),
  student_id       uuid not null references public.profiles(id),
  status           text not null default 'in_progress'
                     check (status in ('in_progress','locked','suspended','submitted')),
  started_at       timestamptz not null default now(),
  deadline_at      timestamptz not null,
  submitted_at     timestamptz,
  submit_kind      text check (submit_kind in ('student','auto_deadline','admin')),
  submit_key       uuid,                       -- idempotency key of the accepted submit
  session_id       uuid not null default gen_random_uuid(),  -- rotates on every (re)entry
  shuffle_seed     int  not null,
  unlock_count     smallint not null default 0,
  violation_count  int  not null default 0,
  locked_at        timestamptz,
  suspended_at     timestamptz,
  auto_score       numeric(8,2),               -- mcq total, set at submit
  manual_score     numeric(8,2),               -- essay total, maintained by grade_essay
  unique (exam_id, student_id)
);
create index on public.attempts (exam_id, status);
create index on public.attempts (deadline_at) where status in ('in_progress','locked');

-- Narrow, frequently updated; kept out of attempts to avoid bloating the wide row.
create table public.attempt_presence (
  attempt_id   uuid primary key references public.attempts(id) on delete cascade,
  last_seen_at timestamptz not null default now()
) with (fillfactor = 70);

create table public.attempt_answers (
  attempt_id          uuid not null references public.attempts(id) on delete cascade,
  exam_item_id        uuid not null references public.exam_items(id),
  selected_option_ids uuid[],
  essay_text          text check (char_length(essay_text) <= 20000),
  client_seq          bigint not null,         -- per-question counter from the client
  saved_at            timestamptz not null default now(),
  auto_points         numeric(6,2),            -- set at submit for mcq
  primary key (attempt_id, exam_item_id)
) with (fillfactor = 70);

create table public.attempt_events (
  id              bigint generated always as identity primary key,
  attempt_id      uuid not null references public.attempts(id) on delete cascade,
  type            text not null check (type in (
                    'started','resumed','tab_hidden','window_blur','fullscreen_exit',
                    'heartbeat_gap','session_takeover','locked','unlock_failed','unlocked',
                    'suspended','reinstated','time_extended','submitted','auto_submitted')),
  actor_id        uuid references public.profiles(id),
  client_event_id uuid,                        -- dedupes client retries
  detail          jsonb not null default '{}',
  ip              inet,
  user_agent      text,
  created_at      timestamptz not null default now(),  -- server time, authoritative
  unique (attempt_id, client_event_id)
);
create index on public.attempt_events (attempt_id, created_at);

create table public.unlock_codes (
  id            uuid primary key default gen_random_uuid(),
  attempt_id    uuid not null references public.attempts(id) on delete cascade,
  code_hash     bytea not null,                -- sha256(attempt_id || ':' || code)
  issued_by     uuid not null references public.profiles(id),
  issued_at     timestamptz not null default now(),
  expires_at    timestamptz not null,
  failed_tries  smallint not null default 0,   -- code is dead at 5
  used_at       timestamptz,
  revoked_at    timestamptz
);
-- At most one live code per attempt; issuing a new one revokes the old one.
create unique index on public.unlock_codes (attempt_id)
  where used_at is null and revoked_at is null;

create table public.essay_grades (
  attempt_id   uuid not null,
  exam_item_id uuid not null,
  grader_id    uuid not null references public.profiles(id),
  points       numeric(6,2) not null check (points >= 0),
  feedback     text,
  graded_at    timestamptz not null default now(),
  primary key (attempt_id, exam_item_id),
  foreign key (attempt_id, exam_item_id)
    references public.attempt_answers(attempt_id, exam_item_id) on delete cascade
);
```

Notes:

- One attempt per student per exam. A re-sit is a new exam, or a later migration adding `attempt_no`.
- Answers are never deleted or cleared by lock, suspension or expiry. Those only change
  `attempts.status`.
- A 6-digit code is short enough to brute-force offline from its hash. The protection is the
  5-minute lifetime, single use, binding to one attempt and the five-try limit, not the hash.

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
| `attempts`, `attempt_answers`, `attempt_events`, `attempt_presence` | **none** (via RPC only) | read if exam staff | read |
| `unlock_codes` | none | none (via RPC only) | none (via RPC only) |
| `essay_grades` | none | read if exam staff; write via RPC | read |
| `audit_logs` | none | none | read |

Students have no direct table access to anything exam-related. Everything they see comes back from a
function that picks its columns explicitly.

For the question-bank and exam tables no API role holds `INSERT`, `UPDATE`, `DELETE` or `TRUNCATE`
at all: staff read through RLS and write only through the functions in section 3. This is checked by
`tests/db/exam-rls.test.ts`.

## 5. RPC functions

All are `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM public, anon`, `GRANT EXECUTE TO
authenticated`. Each one begins by checking `auth.uid()` and the role claim, and takes
`SELECT … FOR UPDATE` on the attempt row before reading state.

### Student

| Function | Behaviour |
|---|---|
| `start_attempt(exam_id)` | Checks: exam approved, inside the window, student is in an assigned classroom. Inserts with `ON CONFLICT (exam_id, student_id) DO NOTHING`, then returns the existing or new attempt. On re-entry it rotates `session_id` and logs `resumed`. |
| `get_attempt_paper(attempt_id)` | Returns items from `exam_items` in shuffled order, the saved answers, and `status`, `deadline_at`, `server_now`. Never joins `exam_item_keys`. |
| `sync_attempt(attempt_id, session_id, answers jsonb)` | Rejects if not owner, wrong session, status ≠ `in_progress`, or past deadline + 5 s. Upserts all answers in one statement with `WHERE excluded.client_seq > attempt_answers.client_seq`. Updates presence. Evaluates the heartbeat gap. Finalizes if the deadline has passed. Returns `status`, `server_now`, `deadline_at`, and the accepted sequence numbers. |
| `report_violation(attempt_id, session_id, type, client_event_id, detail)` | Inserts the event (duplicate `client_event_id` is a no-op). If `in_progress`: when `unlock_count >= max_unlocks` → `suspended`, otherwise → `locked`. Already locked or suspended: event recorded, no state change. |
| `redeem_unlock_code(attempt_id, code)` | Requires status `locked`. Finds the live code; wrong code increments `failed_tries` (revoked at 5) and logs `unlock_failed`. Right code: marks used, `unlock_count + 1`, status `in_progress`, rotates `session_id`, logs `unlocked`. |
| `submit_attempt(attempt_id, idempotency_key)` | Already submitted → returns the stored result. Otherwise sets `submitted`, grades MCQ against `exam_item_keys`, writes `auto_points` and `auto_score`. Allowed from `in_progress` and `locked`; not from `suspended`. |
| `get_attempt_result(attempt_id)` | Returns scores only when `results_released_at` is set. |

### Staff (attempt-related, Day 3–4; question and exam functions are in sections 3.2–3.3)

| Function | Caller | Behaviour |
|---|---|---|
| `issue_unlock_code(attempt_id)` | per `unlock_issuers` | Requires status `locked`. Revokes any live code, stores the hash, returns the plaintext code **once**. |
| `grade_essay(attempt_id, exam_item_id, points, feedback)` | grader, owner, admin | Requires a submitted attempt and `points <= item.points`. Upserts the grade and recomputes `manual_score`. |
| `release_results(exam_id)` | owner, admin | Sets `results_released_at`. |
| `reinstate_attempt(attempt_id, reason)` | admin | `suspended` → `in_progress`; reason is mandatory. |
| `extend_attempt(attempt_id, seconds, reason)` | admin | Moves `deadline_at` forward. |
| `exam_monitor(exam_id)` | exam staff, admin | One aggregate result: per-student status, last seen, unlock and violation counts. |
| `finalize_expired_attempts()` | `pg_cron`, every minute | Submits `in_progress` and `locked` attempts whose deadline has passed, in batches with `FOR UPDATE SKIP LOCKED`. |

Every state-changing function writes `attempt_events` and/or `audit_logs` in the same transaction.

## 6. Storage buckets (all private) — planned, none created yet

| Bucket | Content | Access |
|---|---|---|
| `question-media` | Images in questions | Staff upload; students get signed URLs (TTL ≤ exam duration) created on the server |
| `imports` | Uploaded CSV/XLSX | Uploader and admin |
| `exports` | Generated reports | Signed URL to the requester, 10-minute TTL |
