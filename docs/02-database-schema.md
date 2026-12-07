# 02 — Database Schema

Status: **draft DDL for review**. It becomes real only as numbered files in `supabase/migrations/`,
each with tests. Column lists are complete enough to implement from; minor additions are expected.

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
                 └─(snapshot at publish)──────► exam_items ─1:1─ exam_item_keys
                                                      │
 profiles(student) ──< attempts >── exams             │
                          ├─1:1─ attempt_presence     │
                          ├──< attempt_answers >──────┘
                          │        └─1:1─ essay_grades
                          ├──< attempt_events
                          └──< unlock_codes
 audit_logs   import_jobs   system_settings
```

## 2. Migration order

| File | Contents | State |
|---|---|---|
| `0001_extensions_and_helpers.sql` | `pgcrypto`, `app` schema, default privileges revoked, request helpers | applied |
| `0002_audit.sql` | `audit_logs`, append-only triggers, `app.audit`, row-change trigger | applied |
| `0003_identity.sql` | `profiles`, `classrooms`, `classroom_students`, `subjects`, role helpers, RLS, access-token hook, login throttling | applied |
| `0004_question_bank.sql` | `questions`, `question_options`, `question_keys`, `import_jobs` | Day 2 |
| `0005_exams.sql` | `exams`, `exam_policies`, `exam_staff`, `exam_classrooms`, `exam_items`, `exam_item_keys`, `system_settings`, `publish_exam` | Day 2 |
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

### 3.2 Question bank

```sql
create table public.subjects (
  id    uuid primary key default gen_random_uuid(),
  code  text not null unique,
  name  text not null
);

create table public.questions (
  id          uuid primary key default gen_random_uuid(),
  subject_id  uuid not null references public.subjects(id),
  owner_id    uuid not null references public.profiles(id),
  type        text not null check (type in ('mcq','essay')),
  stem        text not null,                 -- sanitized rich text
  image_path  text,                          -- private storage path
  points      numeric(6,2) not null default 1 check (points > 0),
  difficulty  smallint check (difficulty between 1 and 5),
  tags        text[] not null default '{}',
  is_archived boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.questions (subject_id) where not is_archived;
create index on public.questions using gin (tags);

create table public.question_options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  body        text not null,
  position    smallint not null,
  unique (question_id, position)
);

-- Secrets are in their own table so that no query on questions/options can leak them.
create table public.question_keys (
  question_id        uuid primary key references public.questions(id) on delete cascade,
  correct_option_ids uuid[],                 -- mcq
  model_answer       text,                   -- essay
  rubric             text                    -- essay
);

create table public.import_jobs (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('questions','students')),
  uploaded_by  uuid not null references public.profiles(id),
  file_path    text not null,
  status       text not null check (status in ('validated','committed','failed')),
  total_rows   int  not null default 0,
  error_rows   jsonb not null default '[]',
  created_at   timestamptz not null default now()
);
```

### 3.3 Exams

```sql
create table public.exams (
  id                  uuid primary key default gen_random_uuid(),
  subject_id          uuid not null references public.subjects(id),
  title               text not null,
  instructions        text,
  created_by          uuid not null references public.profiles(id),
  status              text not null default 'draft'
                        check (status in ('draft','published','closed','archived')),
  opens_at            timestamptz not null,
  closes_at           timestamptz not null,
  duration_minutes    int not null check (duration_minutes between 1 and 600),
  shuffle_questions   boolean not null default true,
  shuffle_options     boolean not null default true,
  published_at        timestamptz,
  results_released_at timestamptz,
  created_at          timestamptz not null default now(),
  check (closes_at > opens_at)
);
create index on public.exams (status, opens_at);

-- Written by Academic Admin only. Teachers can read, not change.
create table public.exam_policies (
  exam_id                 uuid primary key references public.exams(id) on delete cascade,
  max_unlocks             smallint not null default 3 check (max_unlocks between 0 and 3),
  unlock_code_ttl_seconds int      not null default 300 check (unlock_code_ttl_seconds between 60 and 900),
  unlock_issuers          text     not null default 'exam_staff'
                            check (unlock_issuers in ('exam_staff','admin_only')),
  require_fullscreen      boolean  not null default true,
  heartbeat_gap_action    text     not null default 'flag'
                            check (heartbeat_gap_action in ('flag','lock')),
  heartbeat_gap_seconds   int      not null default 60,
  updated_by              uuid references public.profiles(id),
  updated_at              timestamptz not null default now()
);
-- system_settings holds one row of the same columns: the default copied into
-- exam_policies when an exam is created.

create table public.exam_staff (
  exam_id    uuid not null references public.exams(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id),
  duty       text not null check (duty in ('owner','proctor','grader')),
  primary key (exam_id, teacher_id, duty)
);

create table public.exam_classrooms (
  exam_id      uuid not null references public.exams(id) on delete cascade,
  classroom_id uuid not null references public.classrooms(id),
  primary key (exam_id, classroom_id)
);

-- Frozen copy of the paper, created by publish_exam().
create table public.exam_items (
  id                 uuid primary key default gen_random_uuid(),
  exam_id            uuid not null references public.exams(id) on delete cascade,
  source_question_id uuid references public.questions(id) on delete set null,
  position           int  not null,
  type               text not null check (type in ('mcq','essay')),
  points             numeric(6,2) not null,
  content            jsonb not null,   -- { stem, image_path, options:[{id, body}] }  no key data
  unique (exam_id, position)
);

create table public.exam_item_keys (
  exam_item_id       uuid primary key references public.exam_items(id) on delete cascade,
  correct_option_ids uuid[],
  model_answer       text,
  rubric             text
);
```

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
- `app.is_exam_staff(exam_id)` → the caller has a row in `exam_staff`

| Table | student | teacher | academic_admin |
|---|---|---|---|
| `profiles` | own row (read) | own row and all student profiles (read) | all; no delete, accounts are deactivated |
| `classrooms`, `classroom_students` | own membership (read) | read | all |
| `subjects` | read | read | all |
| `questions`, `question_options` | **none** | read all, write own | all |
| `question_keys` | **none** | same as the parent question | all |
| `exams` | **none** (via RPC only) | read; write if owner and `draft` | all |
| `exam_policies` | none | read | all |
| `exam_staff`, `exam_classrooms` | none | read; write if owner | all |
| `exam_items` | **none** (via RPC only) | read if exam staff | all |
| `exam_item_keys` | **none** | read if exam staff | all |
| `attempts`, `attempt_answers`, `attempt_events`, `attempt_presence` | **none** (via RPC only) | read if exam staff | read |
| `unlock_codes` | none | none (via RPC only) | none (via RPC only) |
| `essay_grades` | none | read if exam staff; write via RPC | read |
| `audit_logs` | none | none | read |
| `import_jobs` | none | own | all |

Students have no direct table access to anything exam-related. Everything they see comes back from a
function that picks its columns explicitly.

## 5. RPC functions

All are `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL FROM public, anon`, `GRANT EXECUTE TO
authenticated`. Each one begins by checking `auth.uid()` and the role claim, and takes
`SELECT … FOR UPDATE` on the attempt row before reading state.

### Student

| Function | Behaviour |
|---|---|
| `start_attempt(exam_id)` | Checks: exam published, inside the window, student is in an assigned classroom. Inserts with `ON CONFLICT (exam_id, student_id) DO NOTHING`, then returns the existing or new attempt. On re-entry it rotates `session_id` and logs `resumed`. |
| `get_attempt_paper(attempt_id)` | Returns items from `exam_items` in shuffled order, the saved answers, and `status`, `deadline_at`, `server_now`. Never joins `exam_item_keys`. |
| `sync_attempt(attempt_id, session_id, answers jsonb)` | Rejects if not owner, wrong session, status ≠ `in_progress`, or past deadline + 5 s. Upserts all answers in one statement with `WHERE excluded.client_seq > attempt_answers.client_seq`. Updates presence. Evaluates the heartbeat gap. Finalizes if the deadline has passed. Returns `status`, `server_now`, `deadline_at`, and the accepted sequence numbers. |
| `report_violation(attempt_id, session_id, type, client_event_id, detail)` | Inserts the event (duplicate `client_event_id` is a no-op). If `in_progress`: when `unlock_count >= max_unlocks` → `suspended`, otherwise → `locked`. Already locked or suspended: event recorded, no state change. |
| `redeem_unlock_code(attempt_id, code)` | Requires status `locked`. Finds the live code; wrong code increments `failed_tries` (revoked at 5) and logs `unlock_failed`. Right code: marks used, `unlock_count + 1`, status `in_progress`, rotates `session_id`, logs `unlocked`. |
| `submit_attempt(attempt_id, idempotency_key)` | Already submitted → returns the stored result. Otherwise sets `submitted`, grades MCQ against `exam_item_keys`, writes `auto_points` and `auto_score`. Allowed from `in_progress` and `locked`; not from `suspended`. |
| `get_attempt_result(attempt_id)` | Returns scores only when `results_released_at` is set. |

### Staff

| Function | Caller | Behaviour |
|---|---|---|
| `publish_exam(exam_id)` | owner, admin | Validates the paper, snapshots into `exam_items` / `exam_item_keys`, sets `published`. |
| `issue_unlock_code(attempt_id)` | per `unlock_issuers` | Requires status `locked`. Revokes any live code, stores the hash, returns the plaintext code **once**. |
| `grade_essay(attempt_id, exam_item_id, points, feedback)` | grader, owner, admin | Requires a submitted attempt and `points <= item.points`. Upserts the grade and recomputes `manual_score`. |
| `release_results(exam_id)` | owner, admin | Sets `results_released_at`. |
| `reinstate_attempt(attempt_id, reason)` | admin | `suspended` → `in_progress`; reason is mandatory. |
| `extend_attempt(attempt_id, seconds, reason)` | admin | Moves `deadline_at` forward. |
| `exam_monitor(exam_id)` | exam staff, admin | One aggregate result: per-student status, last seen, unlock and violation counts. |
| `finalize_expired_attempts()` | `pg_cron`, every minute | Submits `in_progress` and `locked` attempts whose deadline has passed, in batches with `FOR UPDATE SKIP LOCKED`. |

Every state-changing function writes `attempt_events` and/or `audit_logs` in the same transaction.

## 6. Storage buckets (all private)

| Bucket | Content | Access |
|---|---|---|
| `question-media` | Images in questions | Staff upload; students get signed URLs (TTL ≤ exam duration) created on the server |
| `imports` | Uploaded CSV/XLSX | Uploader and admin |
| `exports` | Generated reports | Signed URL to the requester, 10-minute TTL |
