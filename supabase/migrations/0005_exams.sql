-- 0005: exams, approval workflow, versioned snapshots, unlock policy.
--
-- Lifecycle:  draft -> pending_approval -> approved -> closed
--                 ^          |                 |
--                 |      returned              |
--                 +----------+-----------------+   (reopen_exam: edit again, needs new approval)
--
-- A teacher edits the working copy (exams, exam_questions, exam_classrooms)
-- only while the exam is `draft` or `returned`. submit_exam freezes the paper
-- into a new exam_versions row (exam_items + exam_item_keys). Only an Academic
-- Admin can approve or return it. Students can only ever be given an approved
-- version. Changing anything after approval means reopen_exam, which withdraws
-- the approval, so the next submission is reviewed again.

create table public.system_settings (
  id                      boolean primary key default true check (id),
  max_unlocks             smallint not null default 3 check (max_unlocks between 0 and 3),
  unlock_code_ttl_seconds int      not null default 300 check (unlock_code_ttl_seconds between 60 and 900),
  unlock_issuers          text     not null default 'exam_staff' check (unlock_issuers in ('exam_staff', 'admin_only')),
  require_fullscreen      boolean  not null default true,
  heartbeat_gap_action    text     not null default 'flag' check (heartbeat_gap_action in ('flag', 'lock')),
  heartbeat_gap_seconds   int      not null default 60 check (heartbeat_gap_seconds between 30 and 600),
  updated_by              uuid references public.profiles (id),
  updated_at              timestamptz not null default now()
);
insert into public.system_settings default values;

create table public.exams (
  id                  uuid primary key default gen_random_uuid(),
  subject_id          uuid not null references public.subjects (id),
  title               text not null check (char_length(title) between 1 and 200),
  instructions        text check (char_length(instructions) <= 5000),
  created_by          uuid not null references public.profiles (id),
  status              text not null default 'draft'
                        check (status in ('draft', 'pending_approval', 'returned', 'approved', 'closed', 'archived')),
  opens_at            timestamptz,
  closes_at           timestamptz,
  duration_minutes    int check (duration_minutes between 1 and 600),
  shuffle_questions   boolean not null default true,
  shuffle_options     boolean not null default true,
  -- What students see once results are released. Correct answers are never shown.
  result_visibility   text not null default 'total' check (result_visibility in ('total', 'per_item')),
  -- null = released manually by staff; otherwise hidden until this time.
  results_release_at  timestamptz,
  results_released_at timestamptz,
  approved_version_id uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);
create index exams_status_idx on public.exams (status, opens_at);
create index exams_created_by_idx on public.exams (created_by);

create table public.exam_policies (
  exam_id                 uuid primary key references public.exams (id) on delete cascade,
  max_unlocks             smallint not null check (max_unlocks between 0 and 3),
  unlock_code_ttl_seconds int      not null check (unlock_code_ttl_seconds between 60 and 900),
  unlock_issuers          text     not null check (unlock_issuers in ('exam_staff', 'admin_only')),
  require_fullscreen      boolean  not null,
  heartbeat_gap_action    text     not null check (heartbeat_gap_action in ('flag', 'lock')),
  heartbeat_gap_seconds   int      not null check (heartbeat_gap_seconds between 30 and 600),
  updated_by              uuid references public.profiles (id),
  updated_at              timestamptz not null default now()
);

create table public.exam_staff (
  exam_id    uuid not null references public.exams (id) on delete cascade,
  teacher_id uuid not null references public.profiles (id),
  duty       text not null check (duty in ('owner', 'proctor', 'grader')),
  primary key (exam_id, teacher_id, duty)
);
create index exam_staff_teacher_idx on public.exam_staff (teacher_id);

create table public.exam_classrooms (
  exam_id      uuid not null references public.exams (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete restrict,
  primary key (exam_id, classroom_id)
);
create index exam_classrooms_classroom_idx on public.exam_classrooms (classroom_id);

-- Working copy of the paper: which bank questions, in what order, for how many points.
create table public.exam_questions (
  exam_id     uuid not null references public.exams (id) on delete cascade,
  question_id uuid not null references public.questions (id),
  position    int  not null,
  points      numeric(6,2) not null check (points > 0 and points <= 100),
  primary key (exam_id, question_id),
  unique (exam_id, position)
);

create table public.exam_versions (
  id           uuid primary key default gen_random_uuid(),
  exam_id      uuid not null references public.exams (id) on delete cascade,
  version_no   int  not null,
  status       text not null check (status in ('pending', 'approved', 'returned', 'withdrawn', 'superseded')),
  settings     jsonb not null,           -- title, schedule, classrooms, result settings as submitted
  item_count   int not null,
  total_points numeric(8,2) not null,
  submitted_by uuid not null references public.profiles (id),
  submitted_at timestamptz not null default now(),
  reviewed_by  uuid references public.profiles (id),
  reviewed_at  timestamptz,
  review_note  text check (char_length(review_note) <= 2000),
  unique (exam_id, version_no)
);
alter table public.exams
  add constraint exams_approved_version_fk foreign key (approved_version_id) references public.exam_versions (id);

-- Frozen paper of one version. `content` never contains key data.
create table public.exam_items (
  id                 uuid primary key default gen_random_uuid(),
  exam_version_id    uuid not null references public.exam_versions (id) on delete cascade,
  source_question_id uuid references public.questions (id) on delete set null,
  position           int  not null,
  type               text not null check (type in ('mcq', 'essay')),
  points             numeric(6,2) not null,
  content            jsonb not null,     -- { stem, options: [{ id, body }] }
  unique (exam_version_id, position)
);

create table public.exam_item_keys (
  exam_item_id      uuid primary key references public.exam_items (id) on delete cascade,
  correct_option_id uuid,
  model_answer      text,
  rubric            text
);

-- ---------------------------------------------------------------- access helpers

create function app.can_view_exam(p_exam_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_admin()
      or (app.is_staff() and (
            exists (select 1 from public.exams e where e.id = p_exam_id and e.created_by = (select auth.uid()))
         or exists (select 1 from public.exam_staff s where s.exam_id = p_exam_id and s.teacher_id = (select auth.uid()))));
$$;

create function app.can_view_version(p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select app.can_view_exam(v.exam_id) from public.exam_versions v where v.id = p_version_id), false);
$$;

grant execute on function app.can_view_exam(uuid), app.can_view_version(uuid) to authenticated;

-- ---------------------------------------------------------------- RLS (read-only for staff; students get nothing)

alter table public.system_settings enable row level security;
alter table public.exams           enable row level security;
alter table public.exam_policies   enable row level security;
alter table public.exam_staff      enable row level security;
alter table public.exam_classrooms enable row level security;
alter table public.exam_questions  enable row level security;
alter table public.exam_versions   enable row level security;
alter table public.exam_items      enable row level security;
alter table public.exam_item_keys  enable row level security;

grant select on
  public.system_settings, public.exams, public.exam_policies, public.exam_staff, public.exam_classrooms,
  public.exam_questions, public.exam_versions, public.exam_items, public.exam_item_keys
to authenticated;

create policy system_settings_select_staff on public.system_settings
  for select to authenticated using ((select app.is_staff()));
create policy exams_select on public.exams
  for select to authenticated using (app.can_view_exam(id));
create policy exam_policies_select on public.exam_policies
  for select to authenticated using (app.can_view_exam(exam_id));
create policy exam_staff_select on public.exam_staff
  for select to authenticated using (app.can_view_exam(exam_id));
create policy exam_classrooms_select on public.exam_classrooms
  for select to authenticated using (app.can_view_exam(exam_id));
create policy exam_questions_select on public.exam_questions
  for select to authenticated using (app.can_view_exam(exam_id));
create policy exam_versions_select on public.exam_versions
  for select to authenticated using (app.can_view_exam(exam_id));
create policy exam_items_select on public.exam_items
  for select to authenticated using (app.can_view_version(exam_version_id));
create policy exam_item_keys_select on public.exam_item_keys
  for select to authenticated
  using (exists (select 1 from public.exam_items i
                  where i.id = exam_item_id and app.can_view_version(i.exam_version_id)));

-- ---------------------------------------------------------------- editing the working copy

-- Locks the exam row and checks that the caller may edit it right now.
create function app.editable_exam(p_exam_id uuid)
returns public.exams
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam public.exams;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into v_exam from public.exams e where e.id = p_exam_id for update;
  if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if v_exam.created_by <> (select auth.uid()) and not app.is_admin() then
    perform app.fail('NOT_FOUND', 'P0002');   -- do not reveal other teachers' exams
  end if;
  if v_exam.status not in ('draft', 'returned') then
    perform app.fail('EXAM_NOT_EDITABLE', '55000');
  end if;
  return v_exam;
end;
$$;

-- p_exam: { subject_id, title, instructions?, opens_at?, closes_at?, duration_minutes?,
--           shuffle_questions?, shuffle_options?, result_visibility?, results_release_at? }
create function public.save_exam(p_id uuid, p_exam jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_id      uuid := p_id;
  v_title   text := btrim(coalesce(p_exam ->> 'title', ''));
  v_subject uuid := (p_exam ->> 'subject_id')::uuid;
  v_opens   timestamptz := (p_exam ->> 'opens_at')::timestamptz;
  v_closes  timestamptz := (p_exam ->> 'closes_at')::timestamptz;
  v_minutes int := (p_exam ->> 'duration_minutes')::int;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  if v_title = '' or char_length(v_title) > 200 then perform app.fail('EXAM_TITLE_INVALID'); end if;
  if not exists (select 1 from public.subjects s where s.id = v_subject and s.is_active) then
    perform app.fail('SUBJECT_NOT_FOUND');
  end if;
  if v_opens is not null and v_closes is not null and v_closes <= v_opens then perform app.fail('EXAM_WINDOW_INVALID'); end if;
  if v_minutes is not null and v_minutes not between 1 and 600 then perform app.fail('EXAM_DURATION_INVALID'); end if;
  if coalesce(p_exam ->> 'result_visibility', 'total') not in ('total', 'per_item') then
    perform app.fail('EXAM_RESULT_VISIBILITY_INVALID');
  end if;

  if v_id is null then
    insert into public.exams (subject_id, title, instructions, created_by, opens_at, closes_at, duration_minutes,
                              shuffle_questions, shuffle_options, result_visibility, results_release_at)
    values (v_subject, v_title, nullif(btrim(coalesce(p_exam ->> 'instructions', '')), ''), v_uid,
            v_opens, v_closes, v_minutes,
            coalesce((p_exam ->> 'shuffle_questions')::boolean, true),
            coalesce((p_exam ->> 'shuffle_options')::boolean, true),
            coalesce(p_exam ->> 'result_visibility', 'total'),
            (p_exam ->> 'results_release_at')::timestamptz)
    returning id into v_id;

    insert into public.exam_staff (exam_id, teacher_id, duty) values (v_id, v_uid, 'owner');
    insert into public.exam_policies (exam_id, max_unlocks, unlock_code_ttl_seconds, unlock_issuers,
                                      require_fullscreen, heartbeat_gap_action, heartbeat_gap_seconds)
    select v_id, s.max_unlocks, s.unlock_code_ttl_seconds, s.unlock_issuers,
           s.require_fullscreen, s.heartbeat_gap_action, s.heartbeat_gap_seconds
      from public.system_settings s;
    perform app.audit('exam.create', 'exams', v_id::text, jsonb_build_object('title', v_title));
  else
    perform app.editable_exam(v_id);
    update public.exams
       set subject_id = v_subject, title = v_title,
           instructions = nullif(btrim(coalesce(p_exam ->> 'instructions', '')), ''),
           opens_at = v_opens, closes_at = v_closes, duration_minutes = v_minutes,
           shuffle_questions = coalesce((p_exam ->> 'shuffle_questions')::boolean, true),
           shuffle_options = coalesce((p_exam ->> 'shuffle_options')::boolean, true),
           result_visibility = coalesce(p_exam ->> 'result_visibility', 'total'),
           results_release_at = (p_exam ->> 'results_release_at')::timestamptz,
           updated_at = now()
     where id = v_id;
    perform app.audit('exam.update', 'exams', v_id::text);
  end if;
  return v_id;
end;
$$;

-- p_items: [{ question_id, points? }] in paper order. Replaces the whole list.
create function public.set_exam_questions(p_exam_id uuid, p_items jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  perform app.editable_exam(p_exam_id);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 300 then perform app.fail('EXAM_ITEM_COUNT'); end if;

  if (select count(distinct i.question_id) <> count(*)
        from jsonb_to_recordset(p_items) as i(question_id uuid, points numeric)) then
    perform app.fail('EXAM_ITEM_DUPLICATE');
  end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as i(question_id uuid, points numeric)
              left join public.questions q on q.id = i.question_id and not q.is_archived
              where q.id is null) then
    perform app.fail('EXAM_ITEM_NOT_FOUND');
  end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as i(question_id uuid, points numeric)
              where i.points is not null and (i.points <= 0 or i.points > 100)) then
    perform app.fail('QUESTION_POINTS_INVALID');
  end if;

  delete from public.exam_questions where exam_id = p_exam_id;
  insert into public.exam_questions (exam_id, question_id, position, points)
  select p_exam_id, (i.value ->> 'question_id')::uuid, i.ordinality::int,
         coalesce((i.value ->> 'points')::numeric, q.points)
    from jsonb_array_elements(p_items) with ordinality i
    join public.questions q on q.id = (i.value ->> 'question_id')::uuid;
  get diagnostics v_count = row_count;

  update public.exams set updated_at = now() where id = p_exam_id;
  perform app.audit('exam.set_questions', 'exams', p_exam_id::text, jsonb_build_object('count', v_count));
  return v_count;
end;
$$;

create function public.set_exam_classrooms(p_exam_id uuid, p_classroom_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(p_classroom_ids, '{}');
begin
  perform app.editable_exam(p_exam_id);
  if cardinality(v_ids) > 100 then perform app.fail('EXAM_CLASSROOM_COUNT'); end if;
  if (select count(*) from public.classrooms c where c.id = any(v_ids)) <> (select count(distinct x) from unnest(v_ids) x) then
    perform app.fail('CLASSROOM_NOT_FOUND');
  end if;

  delete from public.exam_classrooms where exam_id = p_exam_id;
  insert into public.exam_classrooms (exam_id, classroom_id) select distinct p_exam_id, x from unnest(v_ids) x;
  update public.exams set updated_at = now() where id = p_exam_id;
  perform app.audit('exam.set_classrooms', 'exams', p_exam_id::text, jsonb_build_object('count', cardinality(v_ids)));
  return cardinality(v_ids);
end;
$$;

-- ---------------------------------------------------------------- approval workflow

-- Freezes the working copy into a new version and sends it for approval.
create function public.submit_exam(p_exam_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam      public.exams;
  v_version   uuid := gen_random_uuid();
  v_no        int;
  v_count     int;
  v_total     numeric;
  q           record;
  v_item_id   uuid;
  v_options   jsonb;
  v_correct   uuid;
begin
  v_exam := app.editable_exam(p_exam_id);

  select count(*), coalesce(sum(points), 0) into v_count, v_total from public.exam_questions where exam_id = p_exam_id;
  if v_count = 0 then perform app.fail('EXAM_NO_QUESTIONS'); end if;
  if not exists (select 1 from public.exam_classrooms where exam_id = p_exam_id) then perform app.fail('EXAM_NO_CLASSROOMS'); end if;
  if v_exam.opens_at is null or v_exam.closes_at is null or v_exam.duration_minutes is null then
    perform app.fail('EXAM_SCHEDULE_MISSING');
  end if;
  if v_exam.closes_at <= now() then perform app.fail('EXAM_WINDOW_PAST'); end if;
  if v_exam.duration_minutes * interval '1 minute' > v_exam.closes_at - v_exam.opens_at then
    perform app.fail('EXAM_DURATION_EXCEEDS_WINDOW');
  end if;
  if exists (select 1 from public.exam_questions eq join public.questions qq on qq.id = eq.question_id
              where eq.exam_id = p_exam_id and qq.is_archived) then
    perform app.fail('EXAM_HAS_ARCHIVED_QUESTION');
  end if;
  -- Every multiple-choice question must have an answer key.
  if exists (select 1 from public.exam_questions eq
              join public.questions qq on qq.id = eq.question_id and qq.type = 'mcq'
              left join public.question_keys k on k.question_id = qq.id
              where eq.exam_id = p_exam_id and k.correct_option_id is null) then
    perform app.fail('EXAM_MISSING_ANSWER_KEY');
  end if;

  select coalesce(max(version_no), 0) + 1 into v_no from public.exam_versions where exam_id = p_exam_id;

  insert into public.exam_versions (id, exam_id, version_no, status, settings, item_count, total_points, submitted_by)
  values (v_version, p_exam_id, v_no, 'pending',
          jsonb_build_object(
            'title', v_exam.title, 'subject_id', v_exam.subject_id, 'instructions', v_exam.instructions,
            'opens_at', v_exam.opens_at, 'closes_at', v_exam.closes_at, 'duration_minutes', v_exam.duration_minutes,
            'shuffle_questions', v_exam.shuffle_questions, 'shuffle_options', v_exam.shuffle_options,
            'result_visibility', v_exam.result_visibility, 'results_release_at', v_exam.results_release_at,
            'classroom_ids', (select coalesce(jsonb_agg(classroom_id order by classroom_id), '[]'::jsonb)
                                from public.exam_classrooms where exam_id = p_exam_id)),
          v_count, v_total, (select auth.uid()));

  for q in
    select eq.position, eq.points, qq.id, qq.type, qq.stem, k.correct_option_id, k.model_answer, k.rubric
      from public.exam_questions eq
      join public.questions qq on qq.id = eq.question_id
      left join public.question_keys k on k.question_id = qq.id
     where eq.exam_id = p_exam_id
     order by eq.position
  loop
    v_item_id := gen_random_uuid();
    -- Options get fresh ids, so a paper never exposes bank ids.
    with o as (
      select gen_random_uuid() as new_id, qo.id, qo.body, qo.position
        from public.question_options qo where qo.question_id = q.id
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', o.new_id, 'body', o.body) order by o.position), '[]'::jsonb),
           (max(o.new_id::text) filter (where o.id = q.correct_option_id))::uuid
      into v_options, v_correct
      from o;

    insert into public.exam_items (id, exam_version_id, source_question_id, position, type, points, content)
    values (v_item_id, v_version, q.id, q.position, q.type, q.points,
            jsonb_build_object('stem', q.stem, 'options', v_options));
    insert into public.exam_item_keys (exam_item_id, correct_option_id, model_answer, rubric)
    values (v_item_id, v_correct, q.model_answer, q.rubric);
  end loop;

  update public.exams set status = 'pending_approval', updated_at = now() where id = p_exam_id;
  perform app.audit('exam.submit', 'exams', p_exam_id::text,
                    jsonb_build_object('version_no', v_no, 'item_count', v_count, 'total_points', v_total));
  return v_version;
end;
$$;

-- Academic Admin only. p_decision: 'approve' | 'return'. A return needs a reason.
create function public.review_exam(p_exam_id uuid, p_decision text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam    public.exams;
  v_version uuid;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;
  if p_decision not in ('approve', 'return') then perform app.fail('REVIEW_DECISION_INVALID'); end if;
  if p_decision = 'return' and (v_note is null or char_length(v_note) < 3) then perform app.fail('REVIEW_REASON_REQUIRED'); end if;
  if char_length(coalesce(v_note, '')) > 2000 then perform app.fail('REVIEW_NOTE_TOO_LONG'); end if;

  select * into v_exam from public.exams e where e.id = p_exam_id for update;
  if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if v_exam.status <> 'pending_approval' then perform app.fail('EXAM_NOT_PENDING', '55000'); end if;

  select v.id into v_version from public.exam_versions v
   where v.exam_id = p_exam_id and v.status = 'pending' order by v.version_no desc limit 1;
  if v_version is null then perform app.fail('EXAM_NOT_PENDING', '55000'); end if;

  if p_decision = 'approve' then
    if v_exam.closes_at <= now() then perform app.fail('EXAM_WINDOW_PAST', '55000'); end if;
    update public.exam_versions set status = 'superseded' where exam_id = p_exam_id and status = 'approved';
    update public.exam_versions
       set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = v_note
     where id = v_version;
    update public.exams set status = 'approved', approved_version_id = v_version, updated_at = now() where id = p_exam_id;
    perform app.audit('exam.approve', 'exams', p_exam_id::text, jsonb_build_object('version_id', v_version));
  else
    update public.exam_versions
       set status = 'returned', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = v_note
     where id = v_version;
    update public.exams set status = 'returned', updated_at = now() where id = p_exam_id;
    perform app.audit('exam.return', 'exams', p_exam_id::text,
                      jsonb_build_object('version_id', v_version, 'reason', v_note));
  end if;
end;
$$;

-- Owner or admin: take a submitted or approved exam back to draft. An approval
-- is withdrawn, so students lose access until a new version is approved.
create function public.reopen_exam(p_exam_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam public.exams;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into v_exam from public.exams e where e.id = p_exam_id for update;
  if not found or (v_exam.created_by <> (select auth.uid()) and not app.is_admin()) then
    perform app.fail('NOT_FOUND', 'P0002');
  end if;
  if v_exam.status not in ('pending_approval', 'approved') then perform app.fail('EXAM_NOT_REOPENABLE', '55000'); end if;

  update public.exam_versions set status = 'withdrawn' where exam_id = p_exam_id and status in ('pending', 'approved');
  update public.exams set status = 'draft', approved_version_id = null, updated_at = now() where id = p_exam_id;
  perform app.audit('exam.reopen', 'exams', p_exam_id::text, jsonb_build_object('from', v_exam.status));
end;
$$;

create function public.archive_exam(p_exam_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.editable_exam(p_exam_id);
  update public.exams set status = 'archived', updated_at = now() where id = p_exam_id;
  perform app.audit('exam.archive', 'exams', p_exam_id::text);
end;
$$;

-- ---------------------------------------------------------------- unlock policy (Academic Admin only)

create function app.checked_policy(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if (p ->> 'max_unlocks')::int not between 0 and 3 then perform app.fail('POLICY_MAX_UNLOCKS'); end if;
  if (p ->> 'unlock_code_ttl_seconds')::int not between 60 and 900 then perform app.fail('POLICY_CODE_TTL'); end if;
  if (p ->> 'unlock_issuers') not in ('exam_staff', 'admin_only') then perform app.fail('POLICY_ISSUERS'); end if;
  if (p ->> 'heartbeat_gap_action') not in ('flag', 'lock') then perform app.fail('POLICY_GAP_ACTION'); end if;
  if (p ->> 'heartbeat_gap_seconds')::int not between 30 and 600 then perform app.fail('POLICY_GAP_SECONDS'); end if;
  if (p ->> 'require_fullscreen')::boolean is null then perform app.fail('POLICY_FULLSCREEN'); end if;
  return p;
end;
$$;

create function public.set_exam_policy(p_exam_id uuid, p_policy jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb;
begin
  if not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;
  p := app.checked_policy(p_policy);
  update public.exam_policies
     set max_unlocks = (p ->> 'max_unlocks')::smallint,
         unlock_code_ttl_seconds = (p ->> 'unlock_code_ttl_seconds')::int,
         unlock_issuers = p ->> 'unlock_issuers',
         require_fullscreen = (p ->> 'require_fullscreen')::boolean,
         heartbeat_gap_action = p ->> 'heartbeat_gap_action',
         heartbeat_gap_seconds = (p ->> 'heartbeat_gap_seconds')::int,
         updated_by = (select auth.uid()), updated_at = now()
   where exam_id = p_exam_id;
  if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;
  perform app.audit('exam.policy_update', 'exams', p_exam_id::text, p);
end;
$$;

create function public.set_default_exam_policy(p_policy jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p jsonb;
begin
  if not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;
  p := app.checked_policy(p_policy);
  update public.system_settings
     set max_unlocks = (p ->> 'max_unlocks')::smallint,
         unlock_code_ttl_seconds = (p ->> 'unlock_code_ttl_seconds')::int,
         unlock_issuers = p ->> 'unlock_issuers',
         require_fullscreen = (p ->> 'require_fullscreen')::boolean,
         heartbeat_gap_action = p ->> 'heartbeat_gap_action',
         heartbeat_gap_seconds = (p ->> 'heartbeat_gap_seconds')::int,
         updated_by = (select auth.uid()), updated_at = now()
   where id;
  perform app.audit('settings.policy_update', 'system_settings', 'default', p);
end;
$$;

-- ---------------------------------------------------------------- student schedule

-- Approved exams assigned to the calling student's classrooms. No paper content.
create function public.student_exam_list()
returns table (id uuid, title text, subject_name text, opens_at timestamptz, closes_at timestamptz,
               duration_minutes int, item_count int, server_now timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.title, s.name, e.opens_at, e.closes_at, e.duration_minutes, v.item_count, now()
    from public.exams e
    join public.subjects s on s.id = e.subject_id
    join public.exam_versions v on v.id = e.approved_version_id
   where e.status = 'approved'
     and (select app.user_role()) = 'student'
     and exists (select 1 from public.exam_classrooms ec
                   join public.classroom_students cs on cs.classroom_id = ec.classroom_id
                  where ec.exam_id = e.id and cs.student_id = (select auth.uid()))
   order by e.opens_at;
$$;

grant execute on function
  public.save_exam(uuid, jsonb),
  public.set_exam_questions(uuid, jsonb),
  public.set_exam_classrooms(uuid, uuid[]),
  public.submit_exam(uuid),
  public.review_exam(uuid, text, text),
  public.reopen_exam(uuid),
  public.archive_exam(uuid),
  public.set_exam_policy(uuid, jsonb),
  public.set_default_exam_policy(jsonb),
  public.student_exam_list()
to authenticated;
