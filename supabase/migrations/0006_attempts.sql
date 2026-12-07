-- 0006: exam runtime. Attempts, answers, security events, unlock codes, and
--       every rule about time, locking, unlocking, suspension and submission.
--       Students have no access to any of these tables; they act only through
--       the functions below, which decide everything from server state.

-- ---------------------------------------------------------------- tables

alter table public.exams drop constraint exams_status_check;
alter table public.exams add constraint exams_status_check
  check (status in ('draft', 'pending_approval', 'returned', 'approved', 'closed', 'cancelled', 'archived'));

create table public.attempts (
  id              uuid primary key default gen_random_uuid(),
  exam_id         uuid not null references public.exams (id),
  exam_version_id uuid not null references public.exam_versions (id),
  student_id      uuid not null references public.profiles (id),
  status          text not null default 'in_progress'
                    check (status in ('in_progress', 'locked', 'suspended', 'submitted', 'cancelled')),
  session_id      uuid not null default gen_random_uuid(),
  started_at      timestamptz not null default now(),
  deadline_at     timestamptz not null,
  last_seen_at    timestamptz not null default now(),
  unlock_count    smallint not null default 0 check (unlock_count between 0 and 3),
  violation_count int not null default 0,
  submitted_at    timestamptz,
  submit_reason   text check (submit_reason in ('student', 'timeout', 'exam_closed', 'admin')),
  submit_key      uuid,
  auto_score      numeric(8,2),
  unique (exam_id, student_id)
);
create index attempts_exam_status_idx on public.attempts (exam_id, status);
create index attempts_open_deadline_idx on public.attempts (deadline_at) where status in ('in_progress', 'locked');

create table public.attempt_answers (
  attempt_id         uuid not null references public.attempts (id),
  exam_item_id       uuid not null references public.exam_items (id),
  selected_option_id uuid,
  essay_text         text check (char_length(essay_text) <= 20000),
  client_seq         bigint not null,
  saved_at           timestamptz not null default now(),
  auto_points        numeric(6,2),
  primary key (attempt_id, exam_item_id)
);

-- What was observed, with server time. A record, never a verdict.
create table public.attempt_events (
  id              bigint generated always as identity primary key,
  attempt_id      uuid not null references public.attempts (id),
  type            text not null,
  detail          jsonb not null default '{}'::jsonb,
  client_event_id uuid,
  actor_id        uuid,
  ip              text,
  user_agent      text,
  created_at      timestamptz not null default now(),
  unique (attempt_id, client_event_id)
);
create index attempt_events_attempt_idx on public.attempt_events (attempt_id, id);

-- One-time codes, bound to one attempt (and so to its student and exam). Stored hashed.
create table public.unlock_codes (
  id           uuid primary key default gen_random_uuid(),
  attempt_id   uuid not null references public.attempts (id),
  exam_id      uuid not null references public.exams (id),
  student_id   uuid not null references public.profiles (id),
  code_hash    text not null,
  issued_by    uuid not null references public.profiles (id),
  issued_at    timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  revoked_at   timestamptz,
  failed_tries smallint not null default 0
);
create index unlock_codes_attempt_idx on public.unlock_codes (attempt_id) where used_at is null and revoked_at is null;

alter table public.attempts        enable row level security;
alter table public.attempt_answers enable row level security;
alter table public.attempt_events  enable row level security;
alter table public.unlock_codes    enable row level security;

-- Staff of the exam read; nobody writes directly. unlock_codes has no policy at all.
grant select on public.attempts, public.attempt_answers, public.attempt_events to authenticated;

create policy attempts_select_staff on public.attempts
  for select to authenticated using (app.can_view_exam(exam_id));
create policy attempt_answers_select_staff on public.attempt_answers
  for select to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and app.can_view_exam(a.exam_id)));
create policy attempt_events_select_staff on public.attempt_events
  for select to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and app.can_view_exam(a.exam_id)));

create trigger attempt_events_no_update_delete
  before update or delete on public.attempt_events
  for each row execute function app.forbid_change();
create trigger attempt_events_no_truncate
  before truncate on public.attempt_events
  for each statement execute function app.forbid_change();

-- ---------------------------------------------------------------- immutability of the paper

-- A frozen paper is never edited or removed, by anyone, through any path.
create trigger exam_items_frozen
  before update or delete on public.exam_items
  for each row execute function app.forbid_change();
create trigger exam_item_keys_frozen
  before update or delete on public.exam_item_keys
  for each row execute function app.forbid_change();
create trigger exam_items_no_truncate
  before truncate on public.exam_items
  for each statement execute function app.forbid_change();
create trigger exam_item_keys_no_truncate
  before truncate on public.exam_item_keys
  for each statement execute function app.forbid_change();

create function app.guard_version_in_use()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'EXAM_VERSION_IMMUTABLE' using errcode = '55000';
  end if;
  if exists (select 1 from public.attempts a where a.exam_version_id = old.id) then
    raise exception 'EXAM_VERSION_IN_USE' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger exam_versions_guard
  before update or delete on public.exam_versions
  for each row execute function app.guard_version_in_use();

create function app.guard_exam_in_use()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.attempts a where a.exam_id = old.id) then
    if tg_op = 'DELETE' then
      raise exception 'EXAM_HAS_ATTEMPTS' using errcode = '55000';
    end if;
    if new.approved_version_id is distinct from old.approved_version_id
       or new.status not in ('approved', 'closed', 'cancelled') then
      raise exception 'EXAM_HAS_ATTEMPTS' using errcode = '55000';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger exams_guard_in_use
  before update or delete on public.exams
  for each row execute function app.guard_exam_in_use();

-- Withdrawing is refused once any student has started (replaces the Day 2 version).
create or replace function public.reopen_exam(p_exam_id uuid)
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
  if exists (select 1 from public.attempts a where a.exam_id = p_exam_id) then
    perform app.fail('EXAM_HAS_ATTEMPTS', '55000');
  end if;

  update public.exam_versions set status = 'withdrawn' where exam_id = p_exam_id and status in ('pending', 'approved');
  update public.exams set status = 'draft', approved_version_id = null, updated_at = now() where id = p_exam_id;
  perform app.audit('exam.reopen', 'exams', p_exam_id::text, jsonb_build_object('from', v_exam.status));
end;
$$;

-- ---------------------------------------------------------------- internal helpers

create function app.attempt_event(p_attempt_id uuid, p_type text, p_detail jsonb default '{}'::jsonb,
                                  p_client_event_id uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted int;
begin
  insert into public.attempt_events (attempt_id, type, detail, client_event_id, actor_id, ip, user_agent)
  values (p_attempt_id, p_type, coalesce(p_detail, '{}'::jsonb), p_client_event_id, (select auth.uid()),
          app.client_ip(), app.client_ua())
  on conflict (attempt_id, client_event_id) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$$;

-- Grades the multiple-choice answers and closes the attempt. Answers are not altered.
create function app.finalize_attempt(p_attempt_id uuid, p_reason text, p_key uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.attempt_answers a
     set auto_points = case when a.selected_option_id is not null and a.selected_option_id = k.correct_option_id
                            then i.points else 0 end
    from public.exam_items i
    join public.exam_item_keys k on k.exam_item_id = i.id
   where a.attempt_id = p_attempt_id and i.id = a.exam_item_id and i.type = 'mcq';

  update public.attempts t
     set status = 'submitted', submitted_at = now(), submit_reason = p_reason, submit_key = p_key,
         auto_score = coalesce((select sum(a.auto_points) from public.attempt_answers a where a.attempt_id = t.id), 0)
   where t.id = p_attempt_id;
  perform app.attempt_event(p_attempt_id, 'submitted', jsonb_build_object('reason', p_reason));
end;
$$;

-- Locks the caller's own attempt row. Other people's attempts do not exist for the caller.
create function app.own_attempt(p_attempt_id uuid)
returns public.attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts;
begin
  if (select app.user_role()) is distinct from 'student' then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into v from public.attempts a
   where a.id = p_attempt_id and a.student_id = (select auth.uid()) for update;
  if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;

  -- The server clock decides: an open attempt past its deadline is closed here,
  -- before anything else is looked at.
  if v.status in ('in_progress', 'locked') and now() >= v.deadline_at then
    perform app.finalize_attempt(v.id, 'timeout');
    select * into v from public.attempts a where a.id = p_attempt_id;
  end if;
  return v;
end;
$$;

-- in_progress → locked, or → suspended when no unlock is left.
create function app.apply_violation(p_attempt_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts;
  v_max smallint;
  v_status text;
begin
  select * into v from public.attempts a where a.id = p_attempt_id for update;
  if v.status <> 'in_progress' then return v.status; end if;
  select p.max_unlocks into v_max from public.exam_policies p where p.exam_id = v.exam_id;
  v_status := case when v.unlock_count >= v_max then 'suspended' else 'locked' end;
  update public.attempts set status = v_status where id = p_attempt_id;
  perform app.attempt_event(p_attempt_id, v_status, jsonb_build_object('unlocks_used', v.unlock_count, 'max_unlocks', v_max));
  return v_status;
end;
$$;

-- Records a silence longer than the policy allows, then marks the attempt as seen now.
create function app.note_presence(p_attempt_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts;
  v_policy public.exam_policies;
  v_gap int;
begin
  select * into v from public.attempts a where a.id = p_attempt_id;
  if v.status = 'in_progress' then
    select * into v_policy from public.exam_policies p where p.exam_id = v.exam_id;
    v_gap := extract(epoch from now() - v.last_seen_at)::int;
    if v_gap > v_policy.heartbeat_gap_seconds then
      update public.attempts set violation_count = violation_count + 1 where id = p_attempt_id;
      perform app.attempt_event(p_attempt_id, 'heartbeat_gap',
                                jsonb_build_object('seconds', v_gap, 'action', v_policy.heartbeat_gap_action));
      if v_policy.heartbeat_gap_action = 'lock' then perform app.apply_violation(p_attempt_id); end if;
    end if;
  end if;
  update public.attempts set last_seen_at = now() where id = p_attempt_id;
end;
$$;

create function app.attempt_state(p_attempt_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'attempt_id', a.id, 'status', a.status, 'server_now', now(), 'deadline_at', a.deadline_at,
           'started_at', a.started_at, 'submitted_at', a.submitted_at,
           'unlocks_used', a.unlock_count, 'max_unlocks', p.max_unlocks, 'require_fullscreen', p.require_fullscreen)
    from public.attempts a join public.exam_policies p on p.exam_id = a.exam_id
   where a.id = p_attempt_id;
$$;

-- ---------------------------------------------------------------- student functions
-- These return { ok, reason?, ...state } instead of raising for expected
-- refusals, so that the events recorded on the way are kept.

create function public.start_attempt(p_exam_id uuid, p_device jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_exam public.exams;
  v public.attempts;
  v_session uuid;
begin
  if (select app.user_role()) is distinct from 'student' then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into v_exam from public.exams e where e.id = p_exam_id;
  if not found
     or not exists (select 1 from public.exam_classrooms ec
                      join public.classroom_students cs on cs.classroom_id = ec.classroom_id
                     where ec.exam_id = p_exam_id and cs.student_id = v_uid) then
    perform app.fail('NOT_FOUND', 'P0002');
  end if;

  select * into v from public.attempts a where a.exam_id = p_exam_id and a.student_id = v_uid for update;
  if not found then
    if v_exam.status <> 'approved' or v_exam.approved_version_id is null then perform app.fail('EXAM_NOT_OPEN', '55000'); end if;
    if now() < v_exam.opens_at then perform app.fail('EXAM_NOT_OPEN_YET', '55000'); end if;
    if now() >= v_exam.closes_at then perform app.fail('EXAM_WINDOW_ENDED', '55000'); end if;

    insert into public.attempts (exam_id, exam_version_id, student_id, deadline_at)
    values (p_exam_id, v_exam.approved_version_id, v_uid,
            least(now() + v_exam.duration_minutes * interval '1 minute', v_exam.closes_at))
    on conflict (exam_id, student_id) do nothing
    returning * into v;
    if v.id is null then   -- a parallel request created it
      select * into v from public.attempts a where a.exam_id = p_exam_id and a.student_id = v_uid for update;
    else
      perform app.attempt_event(v.id, 'started', jsonb_build_object('device', p_device));
      return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'session_id', v.session_id, 'resumed', false);
    end if;
  end if;

  v := app.own_attempt(v.id);
  if v.status in ('in_progress', 'locked') then
    -- One live session per attempt: entering again replaces the previous one.
    perform app.note_presence(v.id);
    v_session := gen_random_uuid();
    update public.attempts set session_id = v_session where id = v.id;
    perform app.attempt_event(v.id, 'resumed', jsonb_build_object('device', p_device));
  end if;
  return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'session_id', v_session, 'resumed', true);
end;
$$;

-- Refuses a request that carries an old session id, and records it.
create function app.session_ok(p_attempt public.attempts, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_session_id is not null and p_session_id = p_attempt.session_id then return true; end if;
  if p_attempt.status in ('in_progress', 'locked') then
    perform app.attempt_event(p_attempt.id, 'session_takeover', '{}'::jsonb);
  end if;
  return false;
end;
$$;

-- The only way a student reads questions. Never touches exam_item_keys.
create function public.get_attempt_paper(p_attempt_id uuid, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.own_attempt(p_attempt_id);
  v_settings jsonb;
  v_exam jsonb;
  v_items jsonb;
  v_answers jsonb;
begin
  select jsonb_build_object('id', e.id, 'title', e.title, 'instructions', e.instructions, 'subject_name', s.name)
    into v_exam
    from public.exams e join public.subjects s on s.id = e.subject_id where e.id = v.exam_id;

  if v.status in ('in_progress', 'locked') and not app.session_ok(v, p_session_id) then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'SESSION_REPLACED', 'exam', v_exam);
  end if;
  -- While locked, suspended or closed there is nothing to read.
  if v.status <> 'in_progress' then
    return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'exam', v_exam, 'items', null, 'answers', null);
  end if;

  select ver.settings into v_settings from public.exam_versions ver where ver.id = v.exam_version_id;

  select coalesce(jsonb_agg(x.item order by x.ord), '[]'::jsonb) into v_items
    from (
      select row_number() over (
               order by case when coalesce((v_settings ->> 'shuffle_questions')::boolean, true)
                             then md5(v.id::text || i.id::text) else lpad(i.position::text, 6, '0') end) as ord,
             jsonb_build_object(
               'id', i.id, 'type', i.type, 'points', i.points, 'stem', i.content ->> 'stem',
               'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.value ->> 'id', 'body', o.value ->> 'body')
                                             order by case when coalesce((v_settings ->> 'shuffle_options')::boolean, true)
                                                           then md5(v.id::text || (o.value ->> 'id'))
                                                           else lpad(o.ordinality::text, 6, '0') end), '[]'::jsonb)
                             from jsonb_array_elements(i.content -> 'options') with ordinality o)) as item
        from public.exam_items i
       where i.exam_version_id = v.exam_version_id) x;

  select coalesce(jsonb_agg(jsonb_build_object('item_id', a.exam_item_id, 'option_id', a.selected_option_id,
                                               'text', a.essay_text, 'seq', a.client_seq)), '[]'::jsonb)
    into v_answers from public.attempt_answers a where a.attempt_id = v.id;

  return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'exam', v_exam, 'items', v_items, 'answers', v_answers);
end;
$$;

-- Autosave and heartbeat in one call.
-- p_answers: [{ item_id, option_id?, text?, seq }]  (seq grows with every change on the client)
create function public.sync_attempt(p_attempt_id uuid, p_session_id uuid, p_answers jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.own_attempt(p_attempt_id);
  v_accepted jsonb := '[]'::jsonb;
  v_count int;
begin
  if jsonb_typeof(coalesce(p_answers, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_answers, '[]'::jsonb)) > 400 then
    perform app.fail('SYNC_PAYLOAD_INVALID');
  end if;
  if v.status not in ('in_progress', 'locked') then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'ATTEMPT_' || upper(v.status), 'accepted', v_accepted);
  end if;
  if not app.session_ok(v, p_session_id) then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'SESSION_REPLACED', 'accepted', v_accepted);
  end if;
  if v.status = 'locked' then
    update public.attempts set last_seen_at = now() where id = v.id;
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'ATTEMPT_LOCKED', 'accepted', v_accepted);
  end if;

  perform app.note_presence(v.id);
  select * into v from public.attempts a where a.id = p_attempt_id;
  if v.status <> 'in_progress' then   -- the silence itself locked or suspended it
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'ATTEMPT_' || upper(v.status), 'accepted', v_accepted);
  end if;

  if jsonb_array_length(coalesce(p_answers, '[]'::jsonb)) > 0 then
    -- Every answer must point at an item of this attempt's paper, and a chosen
    -- option at an option of that item.
    select count(*) into v_count
      from jsonb_to_recordset(p_answers) as r(item_id uuid, option_id uuid, text text, seq bigint)
      left join public.exam_items i on i.id = r.item_id and i.exam_version_id = v.exam_version_id
     where i.id is null or r.seq is null or r.seq < 0
        or (r.option_id is not null and (i.type <> 'mcq' or not exists (
              select 1 from jsonb_array_elements(i.content -> 'options') o where (o ->> 'id')::uuid = r.option_id)))
        or (r.text is not null and (i.type <> 'essay' or char_length(r.text) > 20000));
    if v_count > 0 then perform app.fail('SYNC_ANSWER_INVALID'); end if;
    if (select count(*) <> count(distinct item_id)
          from jsonb_to_recordset(p_answers) as r(item_id uuid)) then
      perform app.fail('SYNC_ANSWER_DUPLICATE');
    end if;

    with incoming as (
      select r.item_id, r.option_id, r.text, r.seq
        from jsonb_to_recordset(p_answers) as r(item_id uuid, option_id uuid, text text, seq bigint)
    ), written as (
      insert into public.attempt_answers as a (attempt_id, exam_item_id, selected_option_id, essay_text, client_seq)
      select v.id, item_id, option_id, text, seq from incoming
      on conflict (attempt_id, exam_item_id) do update
         set selected_option_id = excluded.selected_option_id, essay_text = excluded.essay_text,
             client_seq = excluded.client_seq, saved_at = now()
       where excluded.client_seq > a.client_seq
      returning a.exam_item_id
    )
    -- A resend of something already stored is reported as accepted too.
    select coalesce(jsonb_agg(jsonb_build_object('item_id', i.item_id, 'seq', i.seq)), '[]'::jsonb) into v_accepted
      from incoming i
     where exists (select 1 from written w where w.exam_item_id = i.item_id)
        or exists (select 1 from public.attempt_answers s
                    where s.attempt_id = v.id and s.exam_item_id = i.item_id and s.client_seq >= i.seq);
  end if;

  return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'accepted', v_accepted);
end;
$$;

-- The browser reports what it saw; the server decides what follows.
create function public.report_violation(p_attempt_id uuid, p_session_id uuid, p_type text,
                                        p_client_event_id uuid, p_detail jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.own_attempt(p_attempt_id);
  v_new boolean;
  v_fullscreen boolean;
begin
  if p_type not in ('tab_hidden', 'window_blur', 'fullscreen_exit') then perform app.fail('VIOLATION_TYPE_INVALID'); end if;
  if p_client_event_id is null then perform app.fail('VIOLATION_ID_REQUIRED'); end if;
  if pg_column_size(coalesce(p_detail, '{}'::jsonb)) > 2000 then perform app.fail('VIOLATION_DETAIL_TOO_LARGE'); end if;

  if v.status not in ('in_progress', 'locked') then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'ATTEMPT_' || upper(v.status));
  end if;
  if not app.session_ok(v, p_session_id) then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'SESSION_REPLACED');
  end if;

  v_new := app.attempt_event(v.id, p_type, p_detail, p_client_event_id);
  if v_new then
    update public.attempts set violation_count = violation_count + 1, last_seen_at = now() where id = v.id;
    select p.require_fullscreen into v_fullscreen from public.exam_policies p where p.exam_id = v.exam_id;
    if v.status = 'in_progress' and (p_type <> 'fullscreen_exit' or v_fullscreen) then
      perform app.apply_violation(v.id);
    end if;
  end if;
  return app.attempt_state(v.id) || jsonb_build_object('ok', true);
end;
$$;

create function app.code_hash(p_attempt_id uuid, p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(p_attempt_id::text || ':' || p_code, 'sha256'), 'hex');
$$;

create function public.redeem_unlock_code(p_attempt_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.own_attempt(p_attempt_id);
  v_code public.unlock_codes;
  v_max smallint;
  v_session uuid := gen_random_uuid();
begin
  if v.status <> 'locked' then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'ATTEMPT_NOT_LOCKED');
  end if;
  select p.max_unlocks into v_max from public.exam_policies p where p.exam_id = v.exam_id;
  if v.unlock_count >= v_max then   -- cannot happen through the functions; kept as a hard stop
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'UNLOCK_LIMIT_REACHED');
  end if;

  select * into v_code from public.unlock_codes c
   where c.attempt_id = v.id and c.used_at is null and c.revoked_at is null and c.expires_at > now()
   order by c.issued_at desc limit 1 for update;
  if not found then
    perform app.attempt_event(v.id, 'unlock_failed', jsonb_build_object('why', 'no_live_code'));
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'UNLOCK_CODE_INVALID');
  end if;

  if coalesce(p_code, '') !~ '^[0-9]{6}$' or v_code.code_hash <> app.code_hash(v.id, p_code) then
    update public.unlock_codes
       set failed_tries = failed_tries + 1,
           revoked_at = case when failed_tries + 1 >= 5 then now() end
     where id = v_code.id;
    perform app.attempt_event(v.id, 'unlock_failed', jsonb_build_object('why', 'wrong_code', 'tries', v_code.failed_tries + 1));
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'UNLOCK_CODE_INVALID',
                                                         'tries_left', greatest(0, 4 - v_code.failed_tries));
  end if;

  update public.unlock_codes set used_at = now() where id = v_code.id;
  update public.attempts
     set status = 'in_progress', unlock_count = unlock_count + 1, session_id = v_session, last_seen_at = now()
   where id = v.id;
  perform app.attempt_event(v.id, 'unlocked', jsonb_build_object('unlocks_used', v.unlock_count + 1, 'max_unlocks', v_max,
                                                                 'issued_by', v_code.issued_by));
  return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'session_id', v_session);
end;
$$;

-- Idempotent: a repeat returns the stored outcome. Never returns a score.
create function public.submit_attempt(p_attempt_id uuid, p_idempotency_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.own_attempt(p_attempt_id);
begin
  if v.status = 'submitted' then
    return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'already_submitted', true);
  end if;
  if v.status not in ('in_progress', 'locked') then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'ATTEMPT_' || upper(v.status));
  end if;
  perform app.finalize_attempt(v.id, 'student', p_idempotency_key);
  return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'already_submitted', false);
end;
$$;

-- Schedule with the student's own attempt state (replaces the Day 2 version).
drop function public.student_exam_list();
create function public.student_exam_list()
returns table (id uuid, title text, subject_name text, opens_at timestamptz, closes_at timestamptz,
               duration_minutes int, item_count int, exam_status text, attempt_id uuid, attempt_status text,
               server_now timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.title, s.name, e.opens_at, e.closes_at, e.duration_minutes, v.item_count, e.status,
         a.id,
         case when a.status in ('in_progress', 'locked') and now() >= a.deadline_at then 'submitted' else a.status end,
         now()
    from public.exams e
    join public.subjects s on s.id = e.subject_id
    join public.exam_versions v on v.id = e.approved_version_id
    left join public.attempts a on a.exam_id = e.id and a.student_id = (select auth.uid())
   where (e.status = 'approved' or (e.status in ('closed', 'cancelled') and a.id is not null))
     and (select app.user_role()) = 'student'
     and exists (select 1 from public.exam_classrooms ec
                   join public.classroom_students cs on cs.classroom_id = ec.classroom_id
                  where ec.exam_id = e.id and cs.student_id = (select auth.uid()))
   order by e.opens_at;
$$;

-- Backstop for attempts nobody touches after the deadline. Run by pg_cron (0007).
create function public.finalize_expired_attempts()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_n int := 0;
begin
  for r in select a.id from public.attempts a
            where a.status in ('in_progress', 'locked') and a.deadline_at <= now()
            order by a.deadline_at limit 500 for update skip locked
  loop
    perform app.finalize_attempt(r.id, 'timeout');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------- staff functions

create function app.can_proctor(p_exam_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_admin()
      or (app.is_staff() and exists (
            select 1 from public.exam_staff s
             where s.exam_id = p_exam_id and s.teacher_id = (select auth.uid()) and s.duty in ('owner', 'proctor')));
$$;

-- p_staff: [{ teacher_id, duty: 'proctor' | 'grader' }]. The owner row is kept.
create function public.set_exam_staff(p_exam_id uuid, p_staff jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam public.exams;
  v_count int;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into v_exam from public.exams e where e.id = p_exam_id for update;
  if not found or (v_exam.created_by <> (select auth.uid()) and not app.is_admin()) then
    perform app.fail('NOT_FOUND', 'P0002');
  end if;
  if v_exam.status in ('archived', 'cancelled') then perform app.fail('EXAM_NOT_EDITABLE', '55000'); end if;
  if jsonb_typeof(p_staff) <> 'array' or jsonb_array_length(p_staff) > 100 then perform app.fail('EXAM_STAFF_INVALID'); end if;
  if exists (select 1 from jsonb_to_recordset(p_staff) as r(teacher_id uuid, duty text)
              where r.duty is null or r.duty not in ('proctor', 'grader') or r.teacher_id is null
                 or not exists (select 1 from public.profiles p
                                 where p.id = r.teacher_id and p.is_active and p.role in ('teacher', 'academic_admin'))) then
    perform app.fail('EXAM_STAFF_INVALID');
  end if;

  delete from public.exam_staff where exam_id = p_exam_id and duty <> 'owner';
  insert into public.exam_staff (exam_id, teacher_id, duty)
  select distinct p_exam_id, r.teacher_id, r.duty from jsonb_to_recordset(p_staff) as r(teacher_id uuid, duty text);
  get diagnostics v_count = row_count;
  perform app.audit('exam.set_staff', 'exams', p_exam_id::text, jsonb_build_object('staff', p_staff));
  return v_count;
end;
$$;

-- Returns the plaintext code once. Only its hash is stored.
create function public.issue_unlock_code(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts;
  v_policy public.exam_policies;
  v_code text;
  v_expires timestamptz;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into v from public.attempts a where a.id = p_attempt_id for update;
  if not found or not app.can_view_exam(v.exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;
  select * into v_policy from public.exam_policies p where p.exam_id = v.exam_id;
  if not app.can_proctor(v.exam_id) or (v_policy.unlock_issuers = 'admin_only' and not app.is_admin()) then
    perform app.fail('FORBIDDEN', '42501');
  end if;
  if v.status = 'locked' and now() >= v.deadline_at then
    perform app.finalize_attempt(v.id, 'timeout');
    perform app.fail('ATTEMPT_NOT_LOCKED', '55000');
  end if;
  if v.status <> 'locked' then perform app.fail('ATTEMPT_NOT_LOCKED', '55000'); end if;
  if v.unlock_count >= v_policy.max_unlocks then perform app.fail('UNLOCK_LIMIT_REACHED', '55000'); end if;

  update public.unlock_codes set revoked_at = now()
   where attempt_id = v.id and used_at is null and revoked_at is null;
  v_code := lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0');
  v_expires := now() + v_policy.unlock_code_ttl_seconds * interval '1 second';
  insert into public.unlock_codes (attempt_id, exam_id, student_id, code_hash, issued_by, expires_at)
  values (v.id, v.exam_id, v.student_id, app.code_hash(v.id, v_code), (select auth.uid()), v_expires);

  perform app.attempt_event(v.id, 'code_issued', jsonb_build_object('expires_at', v_expires));
  perform app.audit('attempt.issue_unlock_code', 'attempts', v.id::text,
                    jsonb_build_object('exam_id', v.exam_id, 'student_id', v.student_id));
  return jsonb_build_object('code', v_code, 'expires_at', v_expires,
                            'unlocks_used', v.unlock_count, 'max_unlocks', v_policy.max_unlocks);
end;
$$;

create function app.admin_attempt(p_attempt_id uuid, p_reason text)
returns public.attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts;
begin
  if not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('REASON_REQUIRED'); end if;
  if char_length(p_reason) > 1000 then perform app.fail('REASON_TOO_LONG'); end if;
  select * into v from public.attempts a where a.id = p_attempt_id for update;
  if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;
  return v;
end;
$$;

-- suspended → in_progress. Saved answers are untouched; the unlock count is not reset.
create function public.reinstate_attempt(p_attempt_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.admin_attempt(p_attempt_id, p_reason);
begin
  if v.status <> 'suspended' then perform app.fail('ATTEMPT_NOT_SUSPENDED', '55000'); end if;
  if now() >= v.deadline_at then perform app.fail('ATTEMPT_TIME_OVER', '55000'); end if;
  if (select e.status from public.exams e where e.id = v.exam_id) <> 'approved' then
    perform app.fail('EXAM_NOT_OPEN', '55000');
  end if;
  update public.attempts set status = 'in_progress', session_id = gen_random_uuid(), last_seen_at = now() where id = v.id;
  perform app.attempt_event(v.id, 'reinstated', jsonb_build_object('reason', btrim(p_reason)));
  perform app.audit('attempt.reinstate', 'attempts', v.id::text,
                    jsonb_build_object('reason', btrim(p_reason), 'student_id', v.student_id, 'exam_id', v.exam_id));
  return app.attempt_state(v.id);
end;
$$;

-- Adds time for one student. The change and its reason are kept in the event history.
create function public.extend_attempt(p_attempt_id uuid, p_minutes int, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.admin_attempt(p_attempt_id, p_reason);
  v_new timestamptz;
begin
  if p_minutes is null or p_minutes not between 1 and 180 then perform app.fail('EXTEND_MINUTES_INVALID'); end if;
  if v.status not in ('in_progress', 'locked', 'suspended') then perform app.fail('ATTEMPT_NOT_ACTIVE', '55000'); end if;
  -- Time that already ran out is not given back; the extension counts from now.
  v_new := greatest(v.deadline_at, now()) + p_minutes * interval '1 minute';
  update public.attempts set deadline_at = v_new where id = v.id;
  perform app.attempt_event(v.id, 'time_extended',
                            jsonb_build_object('minutes', p_minutes, 'from', v.deadline_at, 'to', v_new, 'reason', btrim(p_reason)));
  perform app.audit('attempt.extend', 'attempts', v.id::text,
                    jsonb_build_object('minutes', p_minutes, 'from', v.deadline_at, 'to', v_new, 'reason', btrim(p_reason),
                                       'student_id', v.student_id, 'exam_id', v.exam_id));
  return app.attempt_state(v.id);
end;
$$;

-- Accepts a suspended attempt as submitted, with the answers saved so far.
create function public.finalize_suspended_attempt(p_attempt_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.admin_attempt(p_attempt_id, p_reason);
begin
  if v.status <> 'suspended' then perform app.fail('ATTEMPT_NOT_SUSPENDED', '55000'); end if;
  perform app.finalize_attempt(v.id, 'admin');
  perform app.audit('attempt.finalize', 'attempts', v.id::text,
                    jsonb_build_object('reason', btrim(p_reason), 'student_id', v.student_id, 'exam_id', v.exam_id));
  return app.attempt_state(v.id);
end;
$$;

-- Owner or admin: stop the exam now. Open attempts are submitted with what was saved.
create function public.close_exam(p_exam_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam public.exams;
  r record;
  v_n int := 0;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into v_exam from public.exams e where e.id = p_exam_id for update;
  if not found or (v_exam.created_by <> (select auth.uid()) and not app.is_admin()) then
    perform app.fail('NOT_FOUND', 'P0002');
  end if;
  if v_exam.status <> 'approved' then perform app.fail('EXAM_NOT_OPEN', '55000'); end if;

  update public.exams set status = 'closed', updated_at = now() where id = p_exam_id;
  for r in select a.id from public.attempts a
            where a.exam_id = p_exam_id and a.status in ('in_progress', 'locked') for update
  loop
    perform app.finalize_attempt(r.id, 'exam_closed');
    v_n := v_n + 1;
  end loop;
  perform app.audit('exam.close', 'exams', p_exam_id::text, jsonb_build_object('attempts_submitted', v_n));
  return v_n;
end;
$$;

-- Academic Admin only, for emergencies. Nothing is deleted: attempts and answers stay.
create function public.cancel_exam(p_exam_id uuid, p_reason text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam public.exams;
  r record;
  v_n int := 0;
begin
  if not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('REASON_REQUIRED'); end if;
  if char_length(p_reason) > 1000 then perform app.fail('REASON_TOO_LONG'); end if;
  select * into v_exam from public.exams e where e.id = p_exam_id for update;
  if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if v_exam.status not in ('approved', 'closed') then perform app.fail('EXAM_NOT_CANCELLABLE', '55000'); end if;

  update public.exams set status = 'cancelled', updated_at = now() where id = p_exam_id;
  for r in select a.id from public.attempts a
            where a.exam_id = p_exam_id and a.status in ('in_progress', 'locked', 'suspended') for update
  loop
    update public.attempts set status = 'cancelled' where id = r.id;
    perform app.attempt_event(r.id, 'cancelled', jsonb_build_object('reason', btrim(p_reason)));
    v_n := v_n + 1;
  end loop;
  perform app.audit('exam.cancel', 'exams', p_exam_id::text,
                    jsonb_build_object('reason', btrim(p_reason), 'attempts_cancelled', v_n));
  return v_n;
end;
$$;

-- One call for the control screen: counts and one row per assigned student.
create function public.exam_monitor(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
  v_exam jsonb;
begin
  if not app.can_view_exam(p_exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;

  select jsonb_build_object(
           'id', e.id, 'title', e.title, 'status', e.status, 'opens_at', e.opens_at, 'closes_at', e.closes_at,
           'duration_minutes', e.duration_minutes, 'item_count', v.item_count,
           'max_unlocks', p.max_unlocks, 'unlock_issuers', p.unlock_issuers,
           'can_issue_codes', app.can_proctor(e.id) and (p.unlock_issuers = 'exam_staff' or app.is_admin()),
           'can_close', (e.created_by = (select auth.uid()) or app.is_admin()),
           'is_admin', app.is_admin())
    into v_exam
    from public.exams e
    join public.exam_policies p on p.exam_id = e.id
    left join public.exam_versions v on v.id = e.approved_version_id
   where e.id = p_exam_id;

  select coalesce(jsonb_agg(x.row order by x.classroom, x.code), '[]'::jsonb) into v_rows
    from (
      select min(c.name) as classroom, pr.student_code as code,
             jsonb_build_object(
               'student_id', pr.id, 'student_code', pr.student_code, 'full_name', pr.full_name,
               'classroom', min(c.name),
               'attempt_id', a.id,
               'status', case when a.id is null then 'not_started'
                              when a.status in ('in_progress', 'locked') and now() >= a.deadline_at then 'submitted'
                              else a.status end,
               'started_at', a.started_at, 'deadline_at', a.deadline_at, 'last_seen_at', a.last_seen_at,
               'submitted_at', a.submitted_at, 'submit_reason', a.submit_reason,
               'unlocks_used', coalesce(a.unlock_count, 0), 'violations', coalesce(a.violation_count, 0),
               'answered', (select count(*) from public.attempt_answers aa
                             where aa.attempt_id = a.id
                               and (aa.selected_option_id is not null or coalesce(aa.essay_text, '') <> ''))) as row
        from public.exam_classrooms ec
        join public.classrooms c on c.id = ec.classroom_id
        join public.classroom_students cs on cs.classroom_id = c.id
        join public.profiles pr on pr.id = cs.student_id and pr.role = 'student'
        left join public.attempts a on a.exam_id = ec.exam_id and a.student_id = pr.id
       where ec.exam_id = p_exam_id
       group by pr.id, a.id) x;

  return jsonb_build_object('server_now', now(), 'exam', v_exam, 'students', v_rows);
end;
$$;

-- Names of active teachers and admins, for assigning proctors and graders.
create function public.staff_directory()
returns table (id uuid, full_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.role from public.profiles p
   where p.is_active and p.role in ('teacher', 'academic_admin') and app.is_staff()
   order by p.full_name;
$$;
revoke all on function public.staff_directory() from public, anon;
grant execute on function public.staff_directory() to authenticated;

revoke all on function
  public.start_attempt(uuid, jsonb), public.get_attempt_paper(uuid, uuid), public.sync_attempt(uuid, uuid, jsonb),
  public.report_violation(uuid, uuid, text, uuid, jsonb), public.redeem_unlock_code(uuid, text),
  public.submit_attempt(uuid, uuid), public.student_exam_list(), public.finalize_expired_attempts(),
  public.set_exam_staff(uuid, jsonb), public.issue_unlock_code(uuid), public.reinstate_attempt(uuid, text),
  public.extend_attempt(uuid, int, text), public.finalize_suspended_attempt(uuid, text),
  public.close_exam(uuid), public.cancel_exam(uuid, text), public.exam_monitor(uuid)
  from public, anon;

grant execute on function
  public.start_attempt(uuid, jsonb), public.get_attempt_paper(uuid, uuid), public.sync_attempt(uuid, uuid, jsonb),
  public.report_violation(uuid, uuid, text, uuid, jsonb), public.redeem_unlock_code(uuid, text),
  public.submit_attempt(uuid, uuid), public.student_exam_list(),
  public.set_exam_staff(uuid, jsonb), public.issue_unlock_code(uuid), public.reinstate_attempt(uuid, text),
  public.extend_attempt(uuid, int, text), public.finalize_suspended_attempt(uuid, text),
  public.close_exam(uuid), public.cancel_exam(uuid, text), public.exam_monitor(uuid)
  to authenticated;
grant execute on function public.finalize_expired_attempts() to service_role;
