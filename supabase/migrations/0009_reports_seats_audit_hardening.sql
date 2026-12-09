-- 0009: seat numbers, score reports, audit log search, and the fixes from the
--       Day 4 security review that touch sign-in, sessions and the exam page.

-- ================================================================ seat numbers

-- One seat number per classroom. Deferrable, so a whole classroom can be
-- renumbered (two students swapping seats) inside one function call.
alter table public.classroom_students
  add constraint classroom_students_seat_unique unique (classroom_id, seat_no) deferrable initially immediate;

-- Sets seat numbers for students of one classroom, all or nothing.
-- p_seats: [{ "student_id": uuid, "seat_no": 1..999 | null }]
create function public.set_seat_numbers(p_classroom_id uuid, p_seats jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_students uuid[];
  v_seats int[];
  v_updated int;
begin
  if not app.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.classrooms c where c.id = p_classroom_id) then
    perform app.fail('NOT_FOUND', 'P0002');
  end if;
  if jsonb_typeof(p_seats) is distinct from 'array' or jsonb_array_length(p_seats) > 2000 then
    perform app.fail('SEAT_INPUT_INVALID');
  end if;
  begin
    select coalesce(array_agg((x ->> 'student_id')::uuid), '{}'),
           coalesce(array_agg(nullif(x ->> 'seat_no', '')::int), '{}')
      into v_students, v_seats
      from jsonb_array_elements(p_seats) x;
  exception when others then
    perform app.fail('SEAT_INPUT_INVALID');
  end;
  if exists (select 1 from unnest(v_students) s where s is null)
     or (select count(distinct s) from unnest(v_students) s) <> cardinality(v_students) then
    perform app.fail('SEAT_INPUT_INVALID');
  end if;
  if exists (select 1 from unnest(v_seats) n where n is not null and n not between 1 and 999) then
    perform app.fail('SEAT_OUT_OF_RANGE');
  end if;
  if exists (select 1 from unnest(v_seats) n where n is not null group by n having count(*) > 1) then
    perform app.fail('SEAT_DUPLICATE', '55000');
  end if;
  if exists (select 1 from unnest(v_students) s
              where not exists (select 1 from public.classroom_students cs
                                 where cs.classroom_id = p_classroom_id and cs.student_id = s)) then
    perform app.fail('SEAT_STUDENT_NOT_IN_CLASSROOM');
  end if;

  set constraints public.classroom_students_seat_unique deferred;
  update public.classroom_students cs
     set seat_no = i.seat_no
    from unnest(v_students, v_seats) as i(student_id, seat_no)
   where cs.classroom_id = p_classroom_id and cs.student_id = i.student_id
     and cs.seat_no is distinct from i.seat_no;
  get diagnostics v_updated = row_count;
  begin
    set constraints public.classroom_students_seat_unique immediate;
  exception when unique_violation then
    perform app.fail('SEAT_DUPLICATE', '55000');
  end;
  return jsonb_build_object('updated', v_updated);
end;
$$;
revoke all on function public.set_seat_numbers(uuid, jsonb) from public, anon;
grant execute on function public.set_seat_numbers(uuid, jsonb) to authenticated;

-- ================================================================ score reports
-- Reports are for the people who may see scores: the exam's owner, its
-- graders and the Academic Admin (app.can_grade). They are built from points
-- only: no option, key, model answer or rubric is read.

-- One row per student assigned to the exam.
create function app.exam_report_rows(p_exam_id uuid)
returns table (
  student_id uuid, student_code text, full_name text,
  classroom_id uuid, classroom text, seat_no smallint,
  attempt_id uuid, status text, submitted_at timestamptz,
  auto_score numeric, essay_score numeric, score numeric, is_final boolean,
  violation_count int, unlock_count int)
language sql
stable
security definer
set search_path = ''
as $$
  with roster as (
    select distinct on (cs.student_id)
           cs.student_id, c.id as classroom_id, c.name as classroom, cs.seat_no
      from public.exam_classrooms ec
      join public.classrooms c on c.id = ec.classroom_id
      join public.classroom_students cs on cs.classroom_id = c.id
     where ec.exam_id = p_exam_id
     order by cs.student_id, c.name
  )
  select r.student_id, pr.student_code, pr.full_name, r.classroom_id, r.classroom, r.seat_no,
         a.id, coalesce(a.status, 'not_started'), a.submitted_at,
         s.auto_score, s.essay_score, s.auto_score + s.essay_score, s.is_final,
         coalesce(a.violation_count, 0)::int, coalesce(a.unlock_count, 0)::int
    from roster r
    join public.profiles pr on pr.id = r.student_id
    left join public.attempts a on a.exam_id = p_exam_id and a.student_id = r.student_id
    left join app.attempt_scores(p_exam_id) s on s.attempt_id = a.id;
$$;

-- Counts and statistics of a set of report rows, as one JSON object.
-- Average, highest and lowest are over submitted attempts.
create function app.report_summary(p_rows jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
           'assigned', count(*),
           'attended', count(*) filter (where r.status <> 'not_started'),
           'absent', count(*) filter (where r.status = 'not_started'),
           'submitted', count(*) filter (where r.status = 'submitted'),
           'final_count', count(*) filter (where r.status = 'submitted' and r.is_final),
           'provisional_count', count(*) filter (where r.status = 'submitted' and not r.is_final),
           'average', round(avg(r.score) filter (where r.status = 'submitted'), 2),
           'highest', max(r.score) filter (where r.status = 'submitted'),
           'lowest', min(r.score) filter (where r.status = 'submitted'),
           'auto_average', round(avg(r.auto_score) filter (where r.status = 'submitted'), 2),
           'essay_average', round(avg(r.essay_score) filter (where r.status = 'submitted'), 2))
    from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb))
         as r(status text, is_final boolean, score numeric, auto_score numeric, essay_score numeric);
$$;

create function app.exam_report_head(e public.exams)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'id', e.id, 'title', e.title, 'status', e.status,
           'subject_id', s.id, 'subject_code', s.code, 'subject_name', s.name,
           'opens_at', e.opens_at, 'closes_at', e.closes_at,
           'total_points', v.total_points,
           'auto_points', (select coalesce(sum(i.points), 0) from public.exam_items i
                            where i.exam_version_id = v.id and i.type = 'mcq'),
           'essay_points', (select coalesce(sum(i.points), 0) from public.exam_items i
                             where i.exam_version_id = v.id and i.type = 'essay'),
           'exam_over', app.exam_over(e),
           'results_visible', app.results_released(e))
    from public.exam_versions v
    join public.subjects s on s.id = e.subject_id
   where v.id = e.approved_version_id;
$$;

-- Report of one exam: every assigned student, a summary, and a summary per classroom.
create function public.exam_score_report(p_exam_id uuid, p_export text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.exams;
  v_head jsonb;
  v_rows jsonb;
  v_rooms jsonb;
begin
  if not app.can_view_exam(p_exam_id) then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if not app.can_grade(p_exam_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into e from public.exams x where x.id = p_exam_id;
  v_head := app.exam_report_head(e);
  if v_head is null then perform app.fail('EXAM_NOT_APPROVED', '55000'); end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.classroom, r.seat_no nulls last, r.student_code), '[]'::jsonb)
    into v_rows from app.exam_report_rows(p_exam_id) r;

  select coalesce(jsonb_agg(x.summary order by x.classroom), '[]'::jsonb) into v_rooms
    from (select g.classroom,
                 jsonb_build_object('classroom_id', g.classroom_id, 'classroom', g.classroom)
                   || app.report_summary(jsonb_agg(g.row)) as summary
            from (select r ->> 'classroom_id' as classroom_id, r ->> 'classroom' as classroom, r as row
                    from jsonb_array_elements(v_rows) r) g
           group by g.classroom_id, g.classroom) x;

  if p_export is not null then
    perform app.audit('report.export', 'exams', p_exam_id::text,
                      jsonb_build_object('report', 'exam', 'format', left(p_export, 10)));
  end if;
  return jsonb_build_object('exam', v_head, 'summary', app.report_summary(v_rows),
                            'classrooms', v_rooms, 'students', v_rows);
end;
$$;

-- Report of one subject: one line per exam the caller may see scores of.
create function public.subject_score_report(p_subject_id uuid, p_export text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subject jsonb;
  v_exams jsonb := '[]'::jsonb;
  v_all jsonb := '[]'::jsonb;
  v_rows jsonb;
  e public.exams;
begin
  if not app.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name) into v_subject
    from public.subjects s where s.id = p_subject_id;
  if v_subject is null then perform app.fail('NOT_FOUND', 'P0002'); end if;

  for e in
    select x.* from public.exams x
     where x.subject_id = p_subject_id and x.approved_version_id is not null
       and x.status in ('approved', 'closed') and app.can_grade(x.id)
     order by x.opens_at, x.title
  loop
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_rows from app.exam_report_rows(e.id) r;
    v_exams := v_exams || jsonb_build_array(app.exam_report_head(e) || app.report_summary(v_rows));
    v_all := v_all || v_rows;
  end loop;

  if p_export is not null then
    perform app.audit('report.export', 'subjects', p_subject_id::text,
                      jsonb_build_object('report', 'subject', 'format', left(p_export, 10)));
  end if;
  return jsonb_build_object(
    'subject', v_subject, 'exams', v_exams,
    -- Counts across exams; averages across exams with different totals would mean nothing.
    'totals', (select jsonb_build_object('exams', jsonb_array_length(v_exams))
                      || (app.report_summary(v_all) - 'average' - 'highest' - 'lowest' - 'auto_average' - 'essay_average')));
end;
$$;

-- Report of one student: every exam assigned to the student that the caller may see scores of.
create function public.student_score_report(p_student_id uuid, p_export text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student jsonb;
  v_exams jsonb := '[]'::jsonb;
  e public.exams;
  r record;
begin
  if not app.is_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
           'id', p.id, 'student_code', p.student_code, 'full_name', p.full_name,
           'classrooms', (select coalesce(jsonb_agg(jsonb_build_object(
                                    'classroom', c.name, 'academic_year', c.academic_year, 'seat_no', cs.seat_no)
                                    order by c.academic_year desc, c.name), '[]'::jsonb)
                            from public.classroom_students cs join public.classrooms c on c.id = cs.classroom_id
                           where cs.student_id = p.id))
    into v_student
    from public.profiles p where p.id = p_student_id and p.role = 'student';
  if v_student is null then perform app.fail('NOT_FOUND', 'P0002'); end if;

  for e in
    select distinct x.* from public.exams x
      join public.exam_classrooms ec on ec.exam_id = x.id
      join public.classroom_students cs on cs.classroom_id = ec.classroom_id and cs.student_id = p_student_id
     where x.approved_version_id is not null and x.status in ('approved', 'closed') and app.can_grade(x.id)
     order by x.opens_at, x.title
  loop
    select * into r from app.exam_report_rows(e.id) x where x.student_id = p_student_id;
    v_exams := v_exams || jsonb_build_array(
      app.exam_report_head(e) || jsonb_build_object(
        'attempt_status', r.status, 'submitted_at', r.submitted_at, 'auto_score', r.auto_score,
        'essay_score', r.essay_score, 'score', r.score, 'is_final', r.is_final,
        'classroom', r.classroom, 'seat_no', r.seat_no));
  end loop;

  -- A teacher with no exam of this student has nothing to see here.
  if not app.is_admin() and jsonb_array_length(v_exams) = 0 then perform app.fail('NOT_FOUND', 'P0002'); end if;

  if p_export is not null then
    perform app.audit('report.export', 'profiles', p_student_id::text,
                      jsonb_build_object('report', 'student', 'format', left(p_export, 10)));
  end if;
  return jsonb_build_object('student', v_student, 'exams', v_exams);
end;
$$;

-- Exams the caller may open a report of, and the subjects they belong to.
create function public.report_index()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not app.is_staff() then null else jsonb_build_object(
    'exams', (select coalesce(jsonb_agg(jsonb_build_object(
                        'id', x.id, 'title', x.title, 'status', x.status, 'subject_id', s.id,
                        'subject_code', s.code, 'subject_name', s.name, 'opens_at', x.opens_at, 'closes_at', x.closes_at)
                        order by x.opens_at desc nulls last, x.title), '[]'::jsonb)
                from public.exams x join public.subjects s on s.id = x.subject_id
               where x.approved_version_id is not null and x.status in ('approved', 'closed') and app.can_grade(x.id)),
    'subjects', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'exam_count', q.n)
                           order by s.code), '[]'::jsonb)
                   from public.subjects s
                   join lateral (select count(*) as n from public.exams x
                                  where x.subject_id = s.id and x.approved_version_id is not null
                                    and x.status in ('approved', 'closed') and app.can_grade(x.id)) q on q.n > 0)) end;
$$;

revoke all on function public.exam_score_report(uuid, text), public.subject_score_report(uuid, text),
  public.student_score_report(uuid, text), public.report_index() from public, anon;
grant execute on function public.exam_score_report(uuid, text), public.subject_score_report(uuid, text),
  public.student_score_report(uuid, text), public.report_index() to authenticated;

-- ================================================================ audit log viewer
-- Read-only by construction: this is the only reader the app uses, and the
-- table refuses UPDATE, DELETE and TRUNCATE for every role (0002).

create index audit_logs_action_idx on public.audit_logs (action, id desc);

create function public.audit_log_search(
  p_user     text default null,          -- part of a name, student code or sign-in name
  p_action   text default null,          -- a category ("auth") or one action ("auth.login")
  p_from     timestamptz default null,
  p_to       timestamptz default null,
  p_before_id bigint default null,       -- paging: rows older than this id
  p_limit    int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user text := nullif(btrim(coalesce(p_user, '')), '');
  v_action text := nullif(btrim(coalesce(p_action, '')), '');
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_ids uuid[];
  v_like text;
  v_items jsonb;
  v_last bigint;
  v_count int;
begin
  if not app.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_action is not null and v_action !~ '^[a-z_]{1,40}(\.[a-z_]{1,60})?$' then perform app.fail('AUDIT_FILTER_INVALID'); end if;
  if v_user is not null then
    if char_length(v_user) > 100 then perform app.fail('AUDIT_FILTER_INVALID'); end if;
    v_like := '%' || replace(replace(replace(v_user, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    select coalesce(array_agg(q.id), '{}') into v_ids
      from (select p.id from public.profiles p
             where p.full_name ilike v_like or p.student_code ilike v_like or p.email ilike v_like
             limit 500) q;
  end if;

  with page as (
    select l.*
      from public.audit_logs l
     where (p_before_id is null or l.id < p_before_id)
       and (p_from is null or l.created_at >= p_from)
       and (p_to is null or l.created_at < p_to)
       and (v_action is null
            or (position('.' in v_action) > 0 and l.action = v_action)
            or (position('.' in v_action) = 0 and l.action like v_action || '.%'))
       and (v_user is null
            or l.actor_id = any (v_ids)
            or l.entity_id = any (v_ids::text[])
            or l.detail ->> 'identifier' ilike v_like)
     order by l.id desc
     limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'created_at', l.created_at, 'action', l.action,
           'actor_id', l.actor_id, 'actor_role', l.actor_role,
           'actor_name', a.full_name, 'actor_code', coalesce(a.student_code, a.email),
           'entity_type', l.entity_type, 'entity_id', l.entity_id,
           'target_name', t.full_name, 'target_code', coalesce(t.student_code, t.email),
           'detail', l.detail, 'ip', host(l.ip)) order by l.id desc), '[]'::jsonb),
         min(l.id), count(*)
    into v_items, v_last, v_count
    from page l
    left join public.profiles a on a.id = l.actor_id
    left join public.profiles t on l.entity_type in ('profiles', 'auth') and t.id::text = l.entity_id;

  return jsonb_build_object('items', v_items,
                            'next_before_id', case when v_count = v_limit then v_last end);
end;
$$;
revoke all on function public.audit_log_search(text, text, timestamptz, timestamptz, bigint, int) from public, anon;
grant execute on function public.audit_log_search(text, text, timestamptz, timestamptz, bigint, int) to authenticated;

-- ================================================================ sign-in throttle (review finding 5, 8, 9)
-- Before: the check and the record were two calls, a student code and its
-- e-mail form were counted separately, anyone who knew a code could keep that
-- student locked out with ten wrong passwords, and rows were never removed.
-- Now: one function takes a lock on the sign-in name, counts and records in
-- the same transaction. The app passes the canonical sign-in name. Ten
-- failures in five minutes block that name from the same address; other
-- addresses are blocked only after thirty failures in total, so locking a
-- student out from elsewhere takes more than a handful of requests.

alter table app.login_attempts add column ip inet;
create index login_attempts_created_idx on app.login_attempts (created_at);

drop function public.svc_login_allowed(text);
drop function public.svc_login_record(text, boolean, uuid);

-- Returns the id of the recorded attempt, or null when the attempt is refused.
-- The attempt is recorded as failed until svc_login_finish says otherwise, so
-- parallel guesses cannot all pass the check.
create function public.svc_login_begin(p_identifier text, p_ip text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ident text := left(lower(btrim(coalesce(p_identifier, ''))), 320);
  v_ip inet;
  v_same int;
  v_all int;
  v_id bigint;
begin
  begin v_ip := nullif(btrim(coalesce(p_ip, '')), '')::inet; exception when others then v_ip := null; end;
  perform pg_advisory_xact_lock(hashtextextended('login:' || v_ident, 0));
  select count(*) filter (where a.ip is not distinct from v_ip), count(*)
    into v_same, v_all
    from app.login_attempts a
   where a.identifier = v_ident and not a.success and a.created_at > now() - interval '5 minutes';
  if v_same >= 10 or v_all >= 30 then return null; end if;
  insert into app.login_attempts (identifier, success, ip) values (v_ident, false, v_ip) returning id into v_id;
  return v_id;
end;
$$;

create function public.svc_login_finish(p_attempt_id bigint, p_success boolean, p_user_id uuid default null,
                                        p_kind text default 'login')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a app.login_attempts;
begin
  select * into a from app.login_attempts x where x.id = p_attempt_id;
  if not found then return; end if;
  if p_success then
    delete from app.login_attempts x where x.identifier = a.identifier and not x.success;
  end if;
  if p_kind = 'login' then
    insert into public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, detail, ip)
    values (p_user_id,
            coalesce((select p.role from public.profiles p where p.id = p_user_id), 'anonymous'),
            case when p_success then 'auth.login' else 'auth.login_failed' end,
            'auth', coalesce(p_user_id::text, a.identifier),
            jsonb_build_object('identifier', a.identifier), a.ip);
  end if;
end;
$$;

revoke all on function public.svc_login_begin(text, text), public.svc_login_finish(bigint, boolean, uuid, text)
  from public, anon, authenticated;
grant execute on function public.svc_login_begin(text, text), public.svc_login_finish(bigint, boolean, uuid, text)
  to service_role;

create function app.prune_login_attempts()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from app.login_attempts a where a.created_at < now() - interval '1 day';
$$;

do $$
begin
  perform cron.schedule('prune-login-attempts', '17 * * * *', 'select app.prune_login_attempts()');
exception when others then
  raise notice 'pg_cron is not available here (%); login attempts are pruned on password reset only', sqlerrm;
end;
$$;

-- ================================================================ account rules in the database (finding 6, 9)

-- A token is issued only while the Auth e-mail still equals the profile's
-- sign-in name. Changing the e-mail through the Auth API directly therefore
-- ends the account's access instead of creating a second identity.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role   text;
  v_active boolean;
  v_must   boolean;
  v_email  text;
  v_claims jsonb;
begin
  select p.role, p.is_active, p.must_change_password, p.email
    into v_role, v_active, v_must, v_email
    from public.profiles p
   where p.id = (event ->> 'user_id')::uuid;

  if v_role is null or not v_active then
    return jsonb_build_object(
      'error', jsonb_build_object('http_code', 403, 'message', 'Account is not active'));
  end if;
  if lower(coalesce(event -> 'claims' ->> 'email', '')) <> lower(v_email) then
    return jsonb_build_object(
      'error', jsonb_build_object('http_code', 403, 'message', 'Account is not active'));
  end if;

  v_claims := coalesce(event -> 'claims', '{}'::jsonb)
              || jsonb_build_object('user_role', v_role, 'must_change_password', v_must);
  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

-- An account that still has its temporary password can do nothing in the
-- database except change it: every role check answers "no role".
create or replace function app.user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles p
   where p.id = (select auth.uid())
     and p.is_active
     and not p.must_change_password;
$$;

-- After an admin sets a new temporary password, the account's existing
-- sign-ins end: nobody keeps a session that was opened with the old password.
create or replace function public.admin_password_was_reset(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if not app.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.profiles
     set must_change_password = true
   where id = p_user_id
  returning email into v_email;
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  delete from app.login_attempts a where a.identifier = lower(v_email);
  delete from auth.sessions s where s.user_id = p_user_id;

  perform app.audit('auth.password_reset', 'profiles', p_user_id::text);
end;
$$;

-- ================================================================ exam page session (finding 7, 13)
-- Submitting and redeeming a code now need the current page session, like
-- saving answers does: a browser that was replaced by another cannot do either.

drop function public.redeem_unlock_code(uuid, text);
create function public.redeem_unlock_code(p_attempt_id uuid, p_session_id uuid, p_code text)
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
  if not app.session_ok(v, p_session_id) then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'SESSION_REPLACED');
  end if;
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
drop function public.submit_attempt(uuid, uuid);
create function public.submit_attempt(p_attempt_id uuid, p_session_id uuid, p_idempotency_key uuid)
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
  if not app.session_ok(v, p_session_id) then
    return app.attempt_state(v.id) || jsonb_build_object('ok', false, 'reason', 'SESSION_REPLACED');
  end if;
  perform app.finalize_attempt(v.id, 'student', p_idempotency_key);
  return app.attempt_state(v.id) || jsonb_build_object('ok', true, 'already_submitted', false);
end;
$$;

revoke all on function public.redeem_unlock_code(uuid, uuid, text), public.submit_attempt(uuid, uuid, uuid) from public, anon;
grant execute on function public.redeem_unlock_code(uuid, uuid, text), public.submit_attempt(uuid, uuid, uuid) to authenticated;
