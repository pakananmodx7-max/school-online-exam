-- 0008: re-entry policy enforced by the server, essay grading, result
--       publication, and device checks.

-- ---------------------------------------------------------------- re-entry is leaving the page
-- Refreshing, closing the browser and coming back, or opening the exam on
-- another device all arrive as a second start_attempt on a running attempt.
-- The server treats that as leaving the exam page: one violation, attempt
-- locked (or suspended when no unlock is left). It does not depend on the
-- browser reporting anything. A lost connection alone never calls
-- start_attempt, so it is not a violation.

alter table public.attempts add column reentry_free boolean not null default false;
comment on column public.attempts.reentry_free is
  'Set by reinstate_attempt: the student''s next entry is the way back in, not a violation.';

alter table public.classroom_students add column seat_no smallint check (seat_no between 1 and 999);

-- Noisy events that cost the student nothing are capped per type, so that a
-- script cannot fill the table. The cap only limits what is stored: no rule
-- ever depends on whether an event row was written. Violation reports are
-- handled in report_violation; staff and system events are never dropped.
create or replace function app.attempt_event(p_attempt_id uuid, p_type text, p_detail jsonb default '{}'::jsonb,
                                             p_client_event_id uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted int;
begin
  if p_type in ('session_takeover', 'unlock_failed', 'heartbeat_gap', 'resumed')
     and (select count(*) from public.attempt_events e where e.attempt_id = p_attempt_id and e.type = p_type) >= 200 then
    return false;
  end if;
  insert into public.attempt_events (attempt_id, type, detail, client_event_id, actor_id, ip, user_agent)
  values (p_attempt_id, p_type, coalesce(p_detail, '{}'::jsonb), p_client_event_id, (select auth.uid()),
          app.client_ip(), app.client_ua())
  on conflict (attempt_id, client_event_id) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$$;

create or replace function public.start_attempt(p_exam_id uuid, p_device jsonb default null)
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
  if pg_column_size(coalesce(p_device, '{}'::jsonb)) > 4000 then perform app.fail('DEVICE_INFO_TOO_LARGE'); end if;
  -- The share lock makes this wait for a close, cancel or withdrawal in progress and then see its result.
  select * into v_exam from public.exams e where e.id = p_exam_id for share;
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
  if v.status = 'in_progress' then
    if v.reentry_free then
      update public.attempts set reentry_free = false where id = v.id;
    elsif now() - v.started_at > interval '5 seconds' then
      -- (The first seconds are exempt so that a doubled start request is not a violation.)
      update public.attempts set violation_count = violation_count + 1 where id = v.id;
      perform app.attempt_event(v.id, 'page_reentry', jsonb_build_object('device', p_device));
      perform app.apply_violation(v.id);
      select * into v from public.attempts a where a.id = v.id;
    end if;
  end if;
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

-- A stale session id is refused; the takeover is recorded at most once a minute.
create or replace function app.session_ok(p_attempt public.attempts, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_session_id is not null and p_session_id = p_attempt.session_id then return true; end if;
  if p_attempt.status in ('in_progress', 'locked')
     and not exists (select 1 from public.attempt_events e
                      where e.attempt_id = p_attempt.id and e.type = 'session_takeover'
                        and e.created_at > now() - interval '1 minute') then
    perform app.attempt_event(p_attempt.id, 'session_takeover', '{}'::jsonb);
  end if;
  return false;
end;
$$;

-- The consequence of a report is decided from the attempt's state, never from
-- whether the event row could be stored. A report that arrives when the
-- attempt is already locked is kept as a record but is not a second violation
-- (the browser's own report of a refresh arrives after the server has locked
-- the attempt for it). Reports that change nothing are stored up to a cap.
create or replace function public.report_violation(p_attempt_id uuid, p_session_id uuid, p_type text,
                                                   p_client_event_id uuid, p_detail jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.attempts := app.own_attempt(p_attempt_id);
  v_fullscreen boolean;
  v_locks boolean;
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
  -- The same report sent again changes nothing.
  if exists (select 1 from public.attempt_events e where e.attempt_id = v.id and e.client_event_id = p_client_event_id) then
    return app.attempt_state(v.id) || jsonb_build_object('ok', true);
  end if;

  -- A silence before this report is measured like before any other request.
  if v.status = 'in_progress' then
    perform app.note_presence(v.id);
    select * into v from public.attempts a where a.id = p_attempt_id;
  end if;

  select p.require_fullscreen into v_fullscreen from public.exam_policies p where p.exam_id = v.exam_id;
  v_locks := v.status = 'in_progress' and (p_type <> 'fullscreen_exit' or v_fullscreen);

  if v_locks
     or (select count(*) from public.attempt_events e where e.attempt_id = v.id and e.type = p_type) < 200 then
    insert into public.attempt_events (attempt_id, type, detail, client_event_id, actor_id, ip, user_agent)
    values (v.id, p_type, coalesce(p_detail, '{}'::jsonb), p_client_event_id, (select auth.uid()), app.client_ip(), app.client_ua())
    on conflict (attempt_id, client_event_id) do nothing;
  end if;
  if v.status = 'in_progress' then
    update public.attempts set violation_count = violation_count + 1 where id = v.id;
    if v_locks then perform app.apply_violation(v.id); end if;
  end if;
  return app.attempt_state(v.id) || jsonb_build_object('ok', true);
end;
$$;

create or replace function public.reinstate_attempt(p_attempt_id uuid, p_reason text)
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
  -- The unlock count is not reset. The student's next entry is the way back in.
  update public.attempts
     set status = 'in_progress', session_id = gen_random_uuid(), last_seen_at = now(), reentry_free = true
   where id = v.id;
  perform app.attempt_event(v.id, 'reinstated', jsonb_build_object('reason', btrim(p_reason)));
  perform app.audit('attempt.reinstate', 'attempts', v.id::text,
                    jsonb_build_object('reason', btrim(p_reason), 'student_id', v.student_id, 'exam_id', v.exam_id));
  return app.attempt_state(v.id);
end;
$$;

-- ---------------------------------------------------------------- essay grading

create table public.essay_grades (
  attempt_id   uuid not null references public.attempts (id),
  exam_item_id uuid not null references public.exam_items (id),
  -- null = the teacher has saved a comment but not decided the score yet.
  points       numeric(6,2) check (points >= 0),
  feedback     text check (char_length(feedback) <= 2000),
  graded_by    uuid not null references public.profiles (id),
  graded_at    timestamptz not null default now(),
  primary key (attempt_id, exam_item_id)
);
alter table public.essay_grades enable row level security;
grant select on public.essay_grades to authenticated;
create policy essay_grades_select_staff on public.essay_grades
  for select to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and app.can_view_exam(a.exam_id)));

-- Owner, assigned grader, or admin. A proctor does not grade.
create function app.can_grade(p_exam_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_admin()
      or (app.is_staff() and exists (
            select 1 from public.exam_staff s
             where s.exam_id = p_exam_id and s.teacher_id = (select auth.uid()) and s.duty in ('owner', 'grader')));
$$;

-- Students may see results only when the exam is over for everyone: showing
-- which answers scored while a classmate is still sitting the paper would give
-- the key away.
create function app.exam_over(p_exam public.exams)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (p_exam.status = 'closed' or (p_exam.status = 'approved' and now() >= p_exam.closes_at))
     and not exists (select 1 from public.attempts a
                      where a.exam_id = p_exam.id
                        and (a.status in ('in_progress', 'locked') or (a.status = 'suspended' and a.deadline_at > now()))
                        and a.deadline_at > now());
$$;

create function app.results_released(p_exam public.exams)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.exam_over(p_exam)
     and (p_exam.results_released_at is not null
          or (p_exam.results_release_at is not null and now() >= p_exam.results_release_at));
$$;

-- Scores of every submitted attempt of an exam. An essay that was left blank
-- needs no grading and counts as 0. The total is final only when every
-- answered essay has a score.
create function app.attempt_scores(p_exam_id uuid)
returns table (attempt_id uuid, auto_score numeric, essay_score numeric, essay_answered int, essay_graded int, is_final boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id,
         coalesce(a.auto_score, 0),
         coalesce(sum(g.points) filter (where x.answered), 0),
         count(*) filter (where x.answered)::int,
         count(*) filter (where x.answered and g.points is not null)::int,
         count(*) filter (where x.answered and g.points is null) = 0
    from public.attempts a
    left join lateral (
      select i.id as item_id,
             coalesce(btrim(aa.essay_text), '') <> '' as answered
        from public.exam_items i
        left join public.attempt_answers aa on aa.attempt_id = a.id and aa.exam_item_id = i.id
       where i.exam_version_id = a.exam_version_id and i.type = 'essay') x on true
    left join public.essay_grades g on g.attempt_id = a.id and g.exam_item_id = x.item_id
   where a.exam_id = p_exam_id and a.status = 'submitted'
   group by a.id;
$$;

-- One call for the grading screen: the essay questions with their rubric, and
-- every assigned student ordered by classroom, then seat number, then code.
create function public.grading_overview(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exam jsonb;
  v_items jsonb;
  v_rows jsonb;
  e public.exams;
begin
  if not app.can_view_exam(p_exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;
  select * into e from public.exams x where x.id = p_exam_id;

  select jsonb_build_object(
           'id', e.id, 'title', e.title, 'status', e.status, 'total_points', v.total_points, 'item_count', v.item_count,
           'result_visibility', e.result_visibility, 'results_release_at', e.results_release_at,
           'results_released_at', e.results_released_at, 'results_visible', app.results_released(e),
           'can_grade', app.can_grade(e.id),
           'can_publish', (e.created_by = (select auth.uid()) or app.is_admin()))
    into v_exam
    from public.exam_versions v where v.id = e.approved_version_id;
  if v_exam is null then perform app.fail('EXAM_NOT_APPROVED', '55000'); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', i.id, 'position', i.position, 'points', i.points, 'stem', i.content ->> 'stem',
           'model_answer', k.model_answer, 'rubric', k.rubric) order by i.position), '[]'::jsonb)
    into v_items
    from public.exam_items i join public.exam_item_keys k on k.exam_item_id = i.id
   where i.exam_version_id = e.approved_version_id and i.type = 'essay';

  select coalesce(jsonb_agg(x.row order by x.classroom, x.seat_no nulls last, x.code), '[]'::jsonb) into v_rows
    from (
      select min(c.name) as classroom, min(cs.seat_no) as seat_no, pr.student_code as code,
             jsonb_build_object(
               'student_id', pr.id, 'student_code', pr.student_code, 'full_name', pr.full_name,
               'classroom', min(c.name), 'seat_no', min(cs.seat_no),
               'attempt_id', a.id, 'attempt_status', coalesce(a.status, 'not_started'),
               'submitted_at', a.submitted_at,
               'auto_score', s.auto_score, 'essay_score', s.essay_score,
               'essay_answered', coalesce(s.essay_answered, 0), 'essay_graded', coalesce(s.essay_graded, 0),
               'is_final', coalesce(s.is_final, false),
               'total_score', case when s.attempt_id is null then null else s.auto_score + s.essay_score end,
               'grading', case when s.attempt_id is null then 'not_submitted'
                               when s.essay_answered = 0 then 'nothing_to_grade'
                               when s.essay_graded = 0 then 'pending'
                               when s.essay_graded < s.essay_answered then 'partial'
                               else 'done' end) as row
        from public.exam_classrooms ec
        join public.classrooms c on c.id = ec.classroom_id
        join public.classroom_students cs on cs.classroom_id = c.id
        join public.profiles pr on pr.id = cs.student_id and pr.role = 'student'
        left join public.attempts a on a.exam_id = ec.exam_id and a.student_id = pr.id
        left join app.attempt_scores(p_exam_id) s on s.attempt_id = a.id
       where ec.exam_id = p_exam_id
       group by pr.id, a.id, s.attempt_id, s.auto_score, s.essay_score, s.essay_answered, s.essay_graded, s.is_final) x;

  return jsonb_build_object('exam', v_exam, 'essay_items', v_items, 'students', v_rows);
end;
$$;

-- One student's essay answers with the grades saved so far.
create function public.grading_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.attempts;
  v_items jsonb;
  v_student jsonb;
begin
  select * into a from public.attempts x where x.id = p_attempt_id;
  if not found or not app.can_view_exam(a.exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if not app.can_grade(a.exam_id) then perform app.fail('FORBIDDEN', '42501'); end if;

  select jsonb_build_object('student_id', p.id, 'student_code', p.student_code, 'full_name', p.full_name)
    into v_student from public.profiles p where p.id = a.student_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_id', i.id, 'position', i.position, 'max_points', i.points, 'stem', i.content ->> 'stem',
           'model_answer', k.model_answer, 'rubric', k.rubric,
           'answer', aa.essay_text, 'answered', coalesce(btrim(aa.essay_text), '') <> '',
           'points', g.points, 'feedback', g.feedback, 'graded_at', g.graded_at,
           'graded_by_name', (select p.full_name from public.profiles p where p.id = g.graded_by)) order by i.position), '[]'::jsonb)
    into v_items
    from public.exam_items i
    join public.exam_item_keys k on k.exam_item_id = i.id
    left join public.attempt_answers aa on aa.attempt_id = a.id and aa.exam_item_id = i.id
    left join public.essay_grades g on g.attempt_id = a.id and g.exam_item_id = i.id
   where i.exam_version_id = a.exam_version_id and i.type = 'essay';

  return jsonb_build_object('attempt_id', a.id, 'exam_id', a.exam_id, 'status', a.status, 'submitted_at', a.submitted_at,
                            'auto_score', a.auto_score, 'student', v_student, 'items', v_items,
                            'results_visible', app.results_released((select e from public.exams e where e.id = a.exam_id)));
end;
$$;

-- Saves one essay score. p_points null keeps a comment without a score, so a
-- teacher can stop and continue later. Once results are visible to students a
-- change needs a reason. Every save is audit-logged with the old and new value.
create function public.grade_essay(p_attempt_id uuid, p_item_id uuid, p_points numeric, p_feedback text default null,
                                   p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.attempts;
  e public.exams;
  i public.exam_items;
  v_old public.essay_grades;
  v_feedback text := nullif(btrim(coalesce(p_feedback, '')), '');
  v_released boolean;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into a from public.attempts x where x.id = p_attempt_id for update;
  if not found or not app.can_view_exam(a.exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if not app.can_grade(a.exam_id) then perform app.fail('FORBIDDEN', '42501'); end if;
  if a.status <> 'submitted' then perform app.fail('ATTEMPT_NOT_SUBMITTED', '55000'); end if;

  select * into i from public.exam_items x where x.id = p_item_id and x.exam_version_id = a.exam_version_id;
  if not found or i.type <> 'essay' then perform app.fail('GRADE_ITEM_INVALID'); end if;
  if not exists (select 1 from public.attempt_answers aa
                  where aa.attempt_id = a.id and aa.exam_item_id = i.id and coalesce(btrim(aa.essay_text), '') <> '') then
    perform app.fail('GRADE_NO_ANSWER', '55000');
  end if;
  if p_points is not null and (p_points < 0 or p_points > i.points or p_points <> round(p_points, 2)) then
    perform app.fail('GRADE_POINTS_INVALID');
  end if;
  if char_length(coalesce(v_feedback, '')) > 2000 then perform app.fail('GRADE_FEEDBACK_TOO_LONG'); end if;

  select * into e from public.exams x where x.id = a.exam_id;
  select * into v_old from public.essay_grades g where g.attempt_id = a.id and g.exam_item_id = i.id;
  v_released := app.results_released(e);
  if v_released and v_old.points is not null and v_old.points is distinct from p_points then
    if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('REASON_REQUIRED'); end if;
    if char_length(p_reason) > 1000 then perform app.fail('REASON_TOO_LONG'); end if;
  end if;

  insert into public.essay_grades as g (attempt_id, exam_item_id, points, feedback, graded_by)
  values (a.id, i.id, p_points, v_feedback, (select auth.uid()))
  on conflict (attempt_id, exam_item_id) do update
     set points = excluded.points, feedback = excluded.feedback, graded_by = excluded.graded_by, graded_at = now();

  if v_old.points is distinct from p_points or v_old.feedback is distinct from v_feedback then
    perform app.audit('grade.essay', 'attempts', a.id::text,
                      jsonb_build_object('exam_id', a.exam_id, 'student_id', a.student_id, 'item_id', i.id,
                                         'from', v_old.points, 'to', p_points, 'max', i.points,
                                         'after_release', v_released, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
  end if;
  return (select jsonb_build_object('attempt_id', s.attempt_id, 'auto_score', s.auto_score, 'essay_score', s.essay_score,
                                    'essay_answered', s.essay_answered, 'essay_graded', s.essay_graded, 'is_final', s.is_final)
            from app.attempt_scores(a.exam_id) s where s.attempt_id = a.id);
end;
$$;

-- ---------------------------------------------------------------- result publication

-- Owner or admin. p_action: 'release' (show now; only once the exam is over for
-- everyone), 'hide' (take back and clear the schedule), 'schedule' (show from
-- p_release_at, not before the exam window ends). p_visibility optional.
create function public.set_result_publication(p_exam_id uuid, p_action text, p_release_at timestamptz default null,
                                              p_visibility text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.exams;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into e from public.exams x where x.id = p_exam_id for update;
  if not found or not app.can_view_exam(p_exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if e.created_by <> (select auth.uid()) and not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;
  if e.status not in ('approved', 'closed') then perform app.fail('EXAM_NOT_PUBLISHABLE', '55000'); end if;
  if p_action is null or p_action not in ('release', 'hide', 'schedule') then perform app.fail('RESULT_ACTION_INVALID'); end if;
  if p_visibility is not null and p_visibility not in ('total', 'per_item') then perform app.fail('RESULT_VISIBILITY_INVALID'); end if;
  if p_action = 'schedule' and (p_release_at is null or p_release_at <= now()
                               or (e.status = 'approved' and p_release_at < e.closes_at)) then
    perform app.fail('RESULT_RELEASE_TIME_INVALID');
  end if;
  if p_action = 'release' and not app.exam_over(e) then perform app.fail('RESULT_EXAM_STILL_OPEN', '55000'); end if;

  update public.exams
     set result_visibility = coalesce(p_visibility, result_visibility),
         results_released_at = case p_action when 'release' then now() else null end,
         results_release_at = case p_action when 'schedule' then p_release_at when 'hide' then null else results_release_at end,
         updated_at = now()
   where id = p_exam_id
  returning * into e;
  perform app.audit('exam.results_' || p_action, 'exams', p_exam_id::text,
                    jsonb_build_object('release_at', e.results_release_at, 'visibility', e.result_visibility));
  return jsonb_build_object('result_visibility', e.result_visibility, 'results_release_at', e.results_release_at,
                            'results_released_at', e.results_released_at, 'results_visible', app.results_released(e));
end;
$$;

-- The only way a student sees a score. Never reads a correct option, a model
-- answer or a rubric. Before release it says only that results are not out.
create function public.get_my_result(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  e public.exams;
  a public.attempts;
  s record;
  v_head jsonb;
  v_items jsonb;
  v_total numeric;
begin
  if (select app.user_role()) is distinct from 'student' then perform app.fail('FORBIDDEN', '42501'); end if;
  select * into e from public.exams x where x.id = p_exam_id;
  select * into a from public.attempts x where x.exam_id = p_exam_id and x.student_id = v_uid;
  if e.id is null or a.id is null then perform app.fail('NOT_FOUND', 'P0002'); end if;

  v_head := jsonb_build_object(
    'exam', jsonb_build_object('id', e.id, 'title', e.title,
                               'subject_name', (select sb.name from public.subjects sb where sb.id = e.subject_id)),
    'attempt_status', a.status, 'submitted_at', a.submitted_at, 'server_now', now());

  if a.status <> 'submitted' then
    return v_head || jsonb_build_object('available', false, 'why', 'NOT_SUBMITTED');
  end if;
  if not app.results_released(e) then
    return v_head || jsonb_build_object('available', false, 'why', 'NOT_RELEASED',
                                        'release_at', case when e.status in ('approved', 'closed') then e.results_release_at end);
  end if;

  select * into s from app.attempt_scores(p_exam_id) x where x.attempt_id = a.id;
  select v.total_points into v_total from public.exam_versions v where v.id = a.exam_version_id;

  if e.result_visibility = 'per_item' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'number', x.number, 'type', x.type, 'max_points', x.max_points,
             'points', x.points, 'graded', x.graded, 'answered', x.answered, 'feedback', x.feedback) order by x.number), '[]'::jsonb)
      into v_items
      from (
        select row_number() over (order by i.position) as number, i.type, i.points as max_points,
               case when i.type = 'mcq' then coalesce(aa.auto_points, 0)
                    when coalesce(btrim(aa.essay_text), '') = '' then 0
                    else g.points end as points,
               (i.type = 'mcq' or coalesce(btrim(aa.essay_text), '') = '' or g.points is not null) as graded,
               (aa.selected_option_id is not null or coalesce(btrim(aa.essay_text), '') <> '') as answered,
               case when i.type = 'essay' and g.points is not null then g.feedback end as feedback
          from public.exam_items i
          left join public.attempt_answers aa on aa.attempt_id = a.id and aa.exam_item_id = i.id
          left join public.essay_grades g on g.attempt_id = a.id and g.exam_item_id = i.id
         where i.exam_version_id = a.exam_version_id) x;
  end if;

  return v_head || jsonb_build_object(
    'available', true, 'visibility', e.result_visibility, 'total_points', v_total,
    'is_final', s.is_final,
    -- Provisional: multiple-choice only, until every essay has been graded.
    'auto_score', s.auto_score,
    'essay_score', case when s.is_final then s.essay_score end,
    'score', case when s.is_final then s.auto_score + s.essay_score else s.auto_score end,
    'essay_pending', s.essay_answered - s.essay_graded,
    'items', v_items);
end;
$$;

-- Schedule with whether a result can be opened (replaces the Day 3 version).
drop function public.student_exam_list();
create function public.student_exam_list()
returns table (id uuid, title text, subject_name text, opens_at timestamptz, closes_at timestamptz,
               duration_minutes int, item_count int, exam_status text, attempt_id uuid, attempt_status text,
               result_available boolean, server_now timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.title, s.name, e.opens_at, e.closes_at, e.duration_minutes, v.item_count, e.status,
         a.id,
         case when a.status in ('in_progress', 'locked') and now() >= a.deadline_at then 'submitted' else a.status end,
         coalesce(a.status = 'submitted' and app.results_released(e), false),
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

-- ---------------------------------------------------------------- device checks

create table public.device_checks (
  id            bigint generated always as identity primary key,
  student_id    uuid not null references public.profiles (id) on delete cascade,
  exam_id       uuid references public.exams (id) on delete set null,
  checked_at    timestamptz not null default now(),
  browser       text check (char_length(browser) <= 60),
  os            text check (char_length(os) <= 60),
  device_type   text not null default 'unknown' check (device_type in ('desktop', 'tablet', 'phone', 'unknown')),
  user_agent    text check (char_length(user_agent) <= 400),
  screen        text check (char_length(screen) <= 20),
  fullscreen_ok boolean not null,
  visibility_ok boolean not null,
  storage_ok    boolean not null,
  connection_ok boolean not null,
  latency_ms    int check (latency_ms between 0 and 600000),
  clock_skew_seconds int check (clock_skew_seconds between -100000000 and 100000000),
  -- Ready = this device can take the exam under the rules. A phone is not a supported exam device.
  ready         boolean generated always as
                  (visibility_ok and storage_ok and connection_ok and device_type <> 'phone') stored
);
create index device_checks_student_idx on public.device_checks (student_id, checked_at desc);
alter table public.device_checks enable row level security;
grant select on public.device_checks to authenticated;
create policy device_checks_select_admin on public.device_checks
  for select to authenticated using ((select app.is_admin()));

-- A student records the result of the check their browser just ran. The values
-- describe the student's own device and are informational: nothing is
-- authorized on them. The last 20 checks per student are kept.
create function public.record_device_check(p_exam_id uuid, p_result jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.device_checks;
begin
  if (select app.user_role()) is distinct from 'student' then perform app.fail('FORBIDDEN', '42501'); end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' or pg_column_size(p_result) > 4000 then
    perform app.fail('DEVICE_CHECK_INVALID');
  end if;
  if p_exam_id is not null and not exists (
       select 1 from public.exam_classrooms ec join public.classroom_students cs on cs.classroom_id = ec.classroom_id
        where ec.exam_id = p_exam_id and cs.student_id = v_uid) then
    perform app.fail('NOT_FOUND', 'P0002');
  end if;
  if (p_result ->> 'device_type') is not null and (p_result ->> 'device_type') not in ('desktop', 'tablet', 'phone', 'unknown') then
    perform app.fail('DEVICE_CHECK_INVALID');
  end if;

  begin
    insert into public.device_checks (student_id, exam_id, browser, os, device_type, user_agent, screen,
                                      fullscreen_ok, visibility_ok, storage_ok, connection_ok, latency_ms, clock_skew_seconds)
    values (v_uid, p_exam_id,
            left(p_result ->> 'browser', 60), left(p_result ->> 'os', 60), coalesce(p_result ->> 'device_type', 'unknown'),
            left(coalesce(app.client_ua(), p_result ->> 'user_agent'), 400), left(p_result ->> 'screen', 20),
            coalesce((p_result ->> 'fullscreen_ok')::boolean, false), coalesce((p_result ->> 'visibility_ok')::boolean, false),
            coalesce((p_result ->> 'storage_ok')::boolean, false), coalesce((p_result ->> 'connection_ok')::boolean, false),
            (p_result ->> 'latency_ms')::int, (p_result ->> 'clock_skew_seconds')::int)
    returning * into v_row;
  exception when invalid_text_representation or check_violation or numeric_value_out_of_range then
    perform app.fail('DEVICE_CHECK_INVALID');
  end;

  delete from public.device_checks d
   where d.student_id = v_uid
     and d.id not in (select x.id from public.device_checks x where x.student_id = v_uid order by x.checked_at desc, x.id desc limit 20);
  return jsonb_build_object('id', v_row.id, 'checked_at', v_row.checked_at, 'ready', v_row.ready);
end;
$$;

-- Readiness before an exam: every assigned student with their latest check.
create function public.device_readiness(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exam jsonb;
  v_rows jsonb;
begin
  if not app.can_view_exam(p_exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;
  select jsonb_build_object('id', e.id, 'title', e.title, 'status', e.status, 'opens_at', e.opens_at, 'closes_at', e.closes_at,
                            'require_fullscreen', p.require_fullscreen)
    into v_exam from public.exams e join public.exam_policies p on p.exam_id = e.id where e.id = p_exam_id;

  select coalesce(jsonb_agg(x.row order by x.classroom, x.seat_no nulls last, x.code), '[]'::jsonb) into v_rows
    from (
      select min(c.name) as classroom, min(cs.seat_no) as seat_no, pr.student_code as code,
             jsonb_build_object(
               'student_id', pr.id, 'student_code', pr.student_code, 'full_name', pr.full_name,
               'classroom', min(c.name), 'seat_no', min(cs.seat_no),
               'state', case when d.id is null then 'not_checked' when d.ready then 'ready' else 'needs_fix' end,
               'check', case when d.id is null then null else jsonb_build_object(
                  'checked_at', d.checked_at, 'for_this_exam', d.exam_id is not distinct from p_exam_id,
                  'browser', d.browser, 'os', d.os, 'device_type', d.device_type, 'screen', d.screen,
                  'fullscreen_ok', d.fullscreen_ok, 'visibility_ok', d.visibility_ok, 'storage_ok', d.storage_ok,
                  'connection_ok', d.connection_ok, 'latency_ms', d.latency_ms, 'clock_skew_seconds', d.clock_skew_seconds) end) as row
        from public.exam_classrooms ec
        join public.classrooms c on c.id = ec.classroom_id
        join public.classroom_students cs on cs.classroom_id = c.id
        join public.profiles pr on pr.id = cs.student_id and pr.role = 'student'
        left join lateral (select * from public.device_checks dc where dc.student_id = pr.id
                            order by dc.checked_at desc, dc.id desc limit 1) d on true
       where ec.exam_id = p_exam_id
       group by pr.id, d.id, d.ready, d.checked_at, d.exam_id, d.browser, d.os, d.device_type, d.screen, d.fullscreen_ok,
                d.visibility_ok, d.storage_ok, d.connection_ok, d.latency_ms, d.clock_skew_seconds) x;

  return jsonb_build_object('server_now', now(), 'exam', v_exam, 'students', v_rows);
end;
$$;

-- ---------------------------------------------------------------- grants

revoke all on function
  public.start_attempt(uuid, jsonb), public.report_violation(uuid, uuid, text, uuid, jsonb),
  public.reinstate_attempt(uuid, text), public.grading_overview(uuid), public.grading_attempt(uuid),
  public.grade_essay(uuid, uuid, numeric, text, text), public.set_result_publication(uuid, text, timestamptz, text),
  public.get_my_result(uuid), public.student_exam_list(), public.record_device_check(uuid, jsonb),
  public.device_readiness(uuid)
  from public, anon;
grant execute on function
  public.start_attempt(uuid, jsonb), public.report_violation(uuid, uuid, text, uuid, jsonb),
  public.reinstate_attempt(uuid, text), public.grading_overview(uuid), public.grading_attempt(uuid),
  public.grade_essay(uuid, uuid, numeric, text, text), public.set_result_publication(uuid, text, timestamptz, text),
  public.get_my_result(uuid), public.student_exam_list(), public.record_device_check(uuid, jsonb),
  public.device_readiness(uuid)
  to authenticated;
