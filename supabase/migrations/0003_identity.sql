-- 0003: profiles, classrooms, subjects, role helpers, RLS, access-token hook,
--       login throttling and the few service-role entry points.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  role                 text not null check (role in ('academic_admin', 'teacher', 'student')),
  full_name            text not null check (char_length(full_name) between 1 and 200),
  email                text not null unique,   -- sign-in address (synthetic for students)
  student_code         text unique check (student_code ~ '^[A-Za-z0-9]{3,20}$'),
  is_active            boolean not null default true,
  must_change_password boolean not null default true,
  created_at           timestamptz not null default now(),
  check ((role = 'student') = (student_code is not null))
);
create index profiles_role_idx on public.profiles (role);

create table public.classrooms (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 50),
  grade_level   text not null check (char_length(grade_level) between 1 and 20),
  academic_year int  not null check (academic_year between 2000 and 2700),
  created_at    timestamptz not null default now(),
  unique (name, academic_year)
);

create table public.classroom_students (
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  student_id   uuid not null references public.profiles (id) on delete cascade,
  primary key (classroom_id, student_id)
);
create index classroom_students_student_idx on public.classroom_students (student_id);

create table public.subjects (
  id        uuid primary key default gen_random_uuid(),
  code      text not null unique check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name      text not null check (char_length(name) between 1 and 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- role helpers
-- Authorization reads the role from `profiles`, not from the JWT, so that
-- deactivating a user or changing a role takes effect on the next statement.

create function app.user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles p
   where p.id = (select auth.uid())
     and p.is_active;
$$;

create function app.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce(app.user_role() = 'academic_admin', false); $$;

create function app.is_staff()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce(app.user_role() in ('academic_admin', 'teacher'), false); $$;

grant execute on function app.user_role(), app.is_admin(), app.is_staff() to authenticated;

-- ---------------------------------------------------------------- integrity

-- Only students can be classroom members.
create function app.check_classroom_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p
                  where p.id = new.student_id and p.role = 'student') then
    raise exception 'classroom members must be students' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger classroom_students_member_check
  before insert or update on public.classroom_students
  for each row execute function app.check_classroom_member();

-- The system must always keep one active Academic Admin, and a profile's
-- identity columns never change.
create function app.guard_profile_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.created_at <> old.created_at then
      raise exception 'profile identity columns are immutable' using errcode = '42501';
    end if;
    if new.role <> old.role and (old.role = 'student' or new.role = 'student') then
      raise exception 'a student account cannot change role' using errcode = '23514';
    end if;
  end if;

  if old.role = 'academic_admin' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'academic_admin' or not new.is_active)
     and not exists (select 1 from public.profiles p
                      where p.role = 'academic_admin' and p.is_active and p.id <> old.id) then
    raise exception 'the last active academic admin cannot be removed' using errcode = '23514';
  end if;

  return coalesce(new, old);
end;
$$;

create trigger profiles_guard
  before update or delete on public.profiles
  for each row execute function app.guard_profile_change();

-- ---------------------------------------------------------------- audit triggers

create trigger profiles_audit after insert or update or delete on public.profiles
  for each row execute function app.audit_row('id');
create trigger classrooms_audit after insert or update or delete on public.classrooms
  for each row execute function app.audit_row('id');
create trigger classroom_students_audit after insert or update or delete on public.classroom_students
  for each row execute function app.audit_row('classroom_id,student_id');
create trigger subjects_audit after insert or update or delete on public.subjects
  for each row execute function app.audit_row('id');

-- ---------------------------------------------------------------- RLS

alter table public.profiles           enable row level security;
alter table public.classrooms         enable row level security;
alter table public.classroom_students enable row level security;
alter table public.subjects           enable row level security;

-- No DELETE on profiles: accounts are deactivated, never removed, so exam
-- history keeps its owner.
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.classrooms, public.classroom_students, public.subjects
  to authenticated;
grant select on public.audit_logs to authenticated;

-- profiles
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) and is_active);
create policy profiles_select_admin on public.profiles
  for select to authenticated
  using ((select app.is_admin()));
create policy profiles_select_students_by_teacher on public.profiles
  for select to authenticated
  using (role = 'student' and (select app.is_staff()));
create policy profiles_insert_admin on public.profiles
  for insert to authenticated
  with check ((select app.is_admin()));
create policy profiles_update_admin on public.profiles
  for update to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- classrooms
create policy classrooms_select_staff on public.classrooms
  for select to authenticated
  using ((select app.is_staff()));
create policy classrooms_select_member on public.classrooms
  for select to authenticated
  using (exists (select 1 from public.classroom_students cs
                  where cs.classroom_id = id and cs.student_id = (select auth.uid()))
         and (select app.user_role()) = 'student');
create policy classrooms_write_admin on public.classrooms
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- classroom_students
create policy classroom_students_select_staff on public.classroom_students
  for select to authenticated
  using ((select app.is_staff()));
create policy classroom_students_select_own on public.classroom_students
  for select to authenticated
  using (student_id = (select auth.uid()) and (select app.user_role()) = 'student');
create policy classroom_students_write_admin on public.classroom_students
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- subjects
create policy subjects_select_active_user on public.subjects
  for select to authenticated
  using ((select app.user_role()) is not null);
create policy subjects_write_admin on public.subjects
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- audit_logs: admins read; nobody writes through the API.
create policy audit_logs_select_admin on public.audit_logs
  for select to authenticated
  using ((select app.is_admin()));

-- ---------------------------------------------------------------- session helper

-- What the app server asks to learn who is calling. Returns no row for a
-- missing or deactivated profile.
create function public.current_profile()
returns table (id uuid, role text, full_name text, email text, student_code text, must_change_password boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.role, p.full_name, p.email, p.student_code, p.must_change_password
    from public.profiles p
   where p.id = (select auth.uid())
     and p.is_active;
$$;
grant execute on function public.current_profile() to authenticated;

-- ---------------------------------------------------------------- access-token hook

-- Adds user_role to the JWT (used by the app server for routing only) and
-- refuses to issue or refresh a token for a missing or deactivated profile.
create function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role   text;
  v_active boolean;
  v_must   boolean;
  v_claims jsonb;
begin
  select p.role, p.is_active, p.must_change_password
    into v_role, v_active, v_must
    from public.profiles p
   where p.id = (event ->> 'user_id')::uuid;

  if v_role is null or not v_active then
    return jsonb_build_object(
      'error', jsonb_build_object('http_code', 403, 'message', 'Account is not active'));
  end if;

  v_claims := coalesce(event -> 'claims', '{}'::jsonb)
              || jsonb_build_object('user_role', v_role, 'must_change_password', v_must);
  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
grant select on public.profiles to supabase_auth_admin;
create policy profiles_select_auth_hook on public.profiles
  for select to supabase_auth_admin
  using (true);

-- ---------------------------------------------------------------- login throttling

create table app.login_attempts (
  id         bigint generated always as identity primary key,
  identifier text not null,
  success    boolean not null,
  created_at timestamptz not null default now()
);
create index login_attempts_lookup_idx on app.login_attempts (identifier, created_at desc);
alter table app.login_attempts enable row level security;

-- ---------------------------------------------------------------- service-role entry points
-- Called only by the app server with the service-role key, after it has done
-- the corresponding Auth operation.

-- false when the identifier has 10 or more failed sign-ins in the last 5 minutes.
create function public.svc_login_allowed(p_identifier text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) < 10
    from app.login_attempts a
   where a.identifier = lower(trim(p_identifier))
     and not a.success
     and a.created_at > now() - interval '5 minutes';
$$;

create function public.svc_login_record(p_identifier text, p_success boolean, p_user_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ident text := lower(trim(p_identifier));
begin
  insert into app.login_attempts (identifier, success) values (left(v_ident, 320), p_success);
  if p_success then
    delete from app.login_attempts a where a.identifier = v_ident and not a.success;
  end if;
  perform app.audit(
    case when p_success then 'auth.login' else 'auth.login_failed' end,
    'auth', coalesce(p_user_id::text, left(v_ident, 320)),
    jsonb_build_object('identifier', left(v_ident, 320)),
    p_user_id, case when p_user_id is null then 'anonymous' end);
end;
$$;

create function public.svc_password_changed(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set must_change_password = false where id = p_user_id;
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  perform app.audit('auth.password_change', 'profiles', p_user_id::text, '{}'::jsonb, p_user_id);
end;
$$;

-- Creates the first Academic Admin profile. Refuses once any admin exists.
create function public.svc_bootstrap_admin(p_user_id uuid, p_email text, p_full_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('svc_bootstrap_admin'));
  if exists (select 1 from public.profiles where role = 'academic_admin') then
    raise exception 'an academic admin already exists' using errcode = '42501';
  end if;
  insert into public.profiles (id, role, full_name, email, must_change_password)
  values (p_user_id, 'academic_admin', p_full_name, lower(p_email), true);
end;
$$;

grant execute on function
  public.svc_login_allowed(text),
  public.svc_login_record(text, boolean, uuid),
  public.svc_password_changed(uuid),
  public.svc_bootstrap_admin(uuid, text, text)
to service_role;

-- ---------------------------------------------------------------- admin entry point

-- Called with the admin's own JWT right after the app server has set a new
-- temporary password through the Auth admin API.
create function public.admin_password_was_reset(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_code  text;
begin
  if not app.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.profiles
     set must_change_password = true
   where id = p_user_id
  returning email, student_code into v_email, v_code;
  if not found then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;

  delete from app.login_attempts a
   where a.identifier in (lower(v_email), lower(coalesce(v_code, '')));

  perform app.audit('auth.password_reset', 'profiles', p_user_id::text);
end;
$$;
grant execute on function public.admin_password_was_reset(uuid) to authenticated;
