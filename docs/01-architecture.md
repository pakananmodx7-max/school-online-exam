# 01 — Architecture Plan

Status: the application described here is **built and tested locally** through Day 4 (see
`05-five-day-checklist.md` for what is done and what is not). The hosting parts — Vercel, hosted
Supabase, Cloudflare, Turnstile — are **not deployed**, and capacity is **unmeasured**: no k6 run has
been made, so the 500-student figure is a design target, not a result.

## 1. Goals and constraints

| Item | Decision |
|---|---|
| Load target | 500 concurrent students in one exam window, tested to 600 VUs |
| Stack | Next.js (App Router, TypeScript) on Vercel, Supabase (Postgres, Auth, Storage), Cloudflare (WAF, Turnstile), k6 |
| Roles | `academic_admin`, `teacher`, `student` |
| Proctoring | Browser signals only (no webcam or microphone); consequences enforced on the server |
| Non-negotiables | Service-role key never reaches a browser; answer keys never reach a student; the server owns the clock, the lock state and the grade |

## 2. System overview

```
 Student / Teacher / Admin browser
              │  HTTPS
              ▼
 Cloudflare  ── WAF rules, bot rules, Turnstile (login only)
              │
              ▼
 Vercel ── Next.js App Router
   ├─ React UI (server components + client exam shell)
   └─ Route Handlers /api/**  = thin BFF
        • verify session JWT locally (JWKS, no Auth round-trip)
        • validate input (zod), check role
        • exactly ONE database round-trip per hot request
              │
              ▼
 Supabase
   ├─ Auth      (email+password, custom access-token hook adds user_role)
   ├─ Data API  (PostgREST, pooled) ──► SECURITY DEFINER RPC functions
   ├─ Postgres  (RLS on every table, pg_cron sweeper)
   └─ Storage   (private buckets: question images, import files, exports)
```

### The central design rule

**Every exam rule lives in a Postgres function, not in the Next.js layer and not in the browser.**
Starting an attempt, saving answers, the timer, locking, unlocking, suspension, submission and grading
are each one `SECURITY DEFINER` function that takes a row lock on the attempt, checks state and time,
and writes in a single transaction.

Reasons:

1. Supabase's Data API is reachable from the internet with any valid user JWT. If rules lived only in
   Next.js, a student could skip the BFF and talk to the database API directly. With rules in the
   database, that bypass gains nothing.
2. One function call = one transaction = one pooled connection held for a few milliseconds. This is
   what makes 500 concurrent students cheap.
3. State transitions (lock, unlock count, suspend) are race-free because they happen under
   `SELECT … FOR UPDATE` on the attempt row.

## 3. Components

### 3.1 Next.js application

| Area | Route group | Rendering |
|---|---|---|
| Login | `/login` | Server component + Turnstile widget |
| Student | `/student/**` | Lobby is server-rendered; the exam shell is one client component |
| Teacher | `/teacher/**` | Server components, client islands for editors and the monitor |
| Academic Admin | `/admin/**` | Server components |
| API | `/api/**` | Route Handlers, Node.js runtime |

Supabase is used **only on the server** (`@supabase/ssr`, httpOnly cookies). No Supabase client and no
Supabase token in browser JavaScript.

Two server-side Supabase clients, in separate modules:

- `lib/supabase/user.ts` — acts as the signed-in user (their JWT). Used for almost everything.
- `lib/supabase/admin.ts` — service role. Guarded by `import "server-only"`, used only for creating
  auth users during roster import and for storage signing. An ESLint rule restricts which files may
  import it.

### 3.2 Database access and connection pooling

| Path | Used for | Pooling |
|---|---|---|
| Data API RPC (`supabase.rpc`) with the user's JWT | All exam hot-path calls and normal CRUD | PostgREST's own pool; serverless instances hold no Postgres connections |
| Supavisor transaction mode (port 6543), `postgres` driver, `prepare: false`, `max: 1` | Bulk import commit, report export, anything needing a multi-statement transaction from Node | Supavisor |
| Direct connection (port 5432) | Migrations only, from CI or a developer machine | none |

This is the starting choice. If the Day 3 load test shows the Data API as the bottleneck, the hot path
moves to Supavisor transaction mode calling the same functions; the functions do not change.

### 3.3 Exam runtime flow

```
 lobby ──start──► in_progress ──violation──► locked ──valid code──► in_progress
                      │  ▲                      │        (unlock_count + 1)
                      │  └──────────────────────┘
                      │
                      ├─ violation when unlock_count = max_unlocks ──► suspended
                      ├─ student submits ───────────────────────────► submitted
                      └─ deadline passes (lazy check or sweeper) ───► submitted (auto)
 locked ── deadline passes ──► submitted (auto, saved answers kept)
 suspended ── admin reinstates (with reason) ──► in_progress
 suspended ── deadline passes ──► stays suspended until an admin decides
```

Client loop while an attempt is open:

- **`sync`** — one call carries any changed answers plus the heartbeat. Sent 2 s after the last
  change (debounced) and at least every 20 s. The response returns `status`, `server_now` and
  `deadline_at`, so the same call saves answers, keeps presence and tells the client it has been
  locked or has run out of time.
- **`violations`** — sent immediately on `visibilitychange` (hidden), window `blur`, or
  `fullscreenchange` (exit).
- Unsent answers are kept in `localStorage` and replayed on reconnect. Each answer carries a
  per-question sequence number, so replays and out-of-order arrivals are harmless.

### 3.4 Timer

- `deadline_at = least(started_at + duration, exam.closes_at)`, written once at start by the server.
- Every write checks `now() <= deadline_at + 5 s` (allowance for requests already in flight).
- The client shows `deadline_at − (local clock + offset)`, where the offset comes from `server_now`.
  The display is cosmetic; a student who changes their device clock changes nothing.
- The timer **keeps running while an attempt is locked** (default). An admin can add time to an
  individual attempt; that action is audit-logged.
- Expired attempts are finalized two ways: lazily when the student's next request arrives, and by a
  `pg_cron` job every minute for students who have gone away.

### 3.5 Question delivery

- Publishing an exam **snapshots** bank questions into `exam_items` (content) and `exam_item_keys`
  (answers, rubrics). Later edits to the bank cannot change a published paper.
- Students get the paper only through `get_attempt_paper`, which selects from `exam_items` and never
  touches the key table.
- Question and option order are shuffled per attempt from a stored seed, on the server. Option IDs are
  random UUIDs, so order and IDs reveal nothing about correctness.
- Images are in a private bucket and reach students as short-lived signed URLs.

### 3.6 Grading and results

- Multiple choice is graded inside `submit_attempt`, in the same transaction, by a set-based join
  against `exam_item_keys`.
- Essays go to the grading dashboard. Graders see answers by exam item, with the student identity
  hidden by default.
- Students see scores only after a teacher or admin releases results for the exam.

## 4. Capacity plan for 500 students

| Traffic | Estimate | Handling |
|---|---|---|
| `sync` | 500 / 20 s ≈ 25 rps baseline, bursts to ~60 rps | One RPC, one upsert statement for all changed answers |
| Exam start | 500 starts within ~60 s | `start_attempt` is idempotent; paper content cached per exam in the BFF |
| Timer end | 500 submits within seconds | Client adds 0–5 s random delay; server finalizes anyway, so a missed submit loses nothing |
| Login | 500 sign-ins | Lobby opens 15–30 min early so logins spread out; Auth rate limits raised; sessions outlive the exam |
| Monitoring | A few teachers polling every 5 s | One aggregate query on indexed columns |

Database write optimizations:

- `attempt_answers` has a composite primary key and no secondary indexes, with `fillfactor = 70` so
  repeated autosaves are HOT updates.
- Heartbeats update a narrow `attempt_presence` row instead of the wide `attempts` row.
- Students do not use Supabase Realtime (the Pro plan's included concurrent-connection quota is 500,
  which leaves no margin). Lock state arrives in the `sync` response.

Infrastructure assumptions to confirm before Day 1:

- Supabase **Pro** with at least **Small** compute for staging and production; the k6 runs decide
  whether Medium is needed.
- Vercel Pro (function concurrency and duration limits on Hobby are too low for an exam).
- The school network sends all students through **one or a few public IPs**. Therefore no per-IP rate
  limits on exam endpoints; limits are per user. The school's egress IPs are allow-listed in
  Cloudflare.

## 5. Environments and delivery

| Environment | Supabase | Vercel | Purpose |
|---|---|---|---|
| local | `supabase start` (Docker) | `next dev` | Development and integration tests |
| staging | Separate project, same compute as production | Preview deployment | E2E and k6 |
| production | Production project | Production deployment behind Cloudflare | Real exams |

- Schema changes only through `supabase/migrations/*.sql`, applied by CI.
- CI on every push: typecheck, lint, unit tests, database tests against a local Supabase, build.
- Secrets live in Vercel and GitHub encrypted settings. `SUPABASE_SERVICE_ROLE_KEY` has no
  `NEXT_PUBLIC_` variant and CI fails if the string appears in the client bundle.

## 6. Repository layout (planned)

```
app/
  (auth)/login/
  student/  teacher/  admin/
  api/
components/
lib/
  supabase/{user,admin}.ts
  auth/        # session, role guards
  validation/  # zod schemas shared by UI and API
  exam/        # client exam shell: sync queue, violation detector, timer
supabase/
  migrations/
  tests/       # pgTAP: RLS and RPC behaviour
tests/
  integration/ # Vitest against local Supabase
  e2e/         # Playwright
load/          # k6 scripts and seed data
docs/
```

## 7. Model routing

| Work | Model |
|---|---|
| Architecture, security review of RLS/RPC, final audit | Fable |
| Migrations, RPC functions, BFF, integration, k6 analysis, hard debugging | Opus |
| Pages, forms, dashboards, ordinary features | Sonnet |
| Formatting, renames, boilerplate, seed data | Haiku |

## 8. Known limits (stated up front)

- Tab, visibility and fullscreen signals originate in the browser. A student who tampers with the page
  can suppress them. The server compensates with heartbeat-gap detection and single-session binding
  (see the security model), but it cannot see a second device on the desk. Human invigilation is still
  required.
- The Fullscreen API does not exist on iPhone Safari. The plan assumes school computers, Chromebooks
  or iPads. If students use phones, the fullscreen rule must be off for those exams.
- Eleven modules in five days leaves little slack. The checklist orders work by risk so that if time
  runs out, what is missing is reporting polish, not exam integrity.
