-- 0004: question bank. Answer keys live in their own table. Students have no
--       access to any of these tables; staff read them, and every write goes
--       through the functions below.

create table public.questions (
  id          uuid primary key default gen_random_uuid(),
  subject_id  uuid not null references public.subjects (id),
  owner_id    uuid not null references public.profiles (id),
  type        text not null check (type in ('mcq', 'essay')),
  stem        text not null check (char_length(stem) between 1 and 10000),
  points      numeric(6,2) not null default 1 check (points > 0 and points <= 100),
  difficulty  smallint check (difficulty between 1 and 5),
  tags        text[] not null default '{}',
  is_archived boolean not null default false,
  revision    int not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index questions_subject_idx on public.questions (subject_id) where not is_archived;
create index questions_owner_idx on public.questions (owner_id);

create table public.question_options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 2000),
  position    smallint not null,
  unique (question_id, position)
);

create table public.question_keys (
  question_id       uuid primary key references public.questions (id) on delete cascade,
  correct_option_id uuid references public.question_options (id) on delete cascade,
  model_answer      text check (char_length(model_answer) <= 10000),
  rubric            text check (char_length(rubric) <= 10000)
);

alter table public.questions        enable row level security;
alter table public.question_options enable row level security;
alter table public.question_keys    enable row level security;

grant select on public.questions, public.question_options, public.question_keys to authenticated;

create policy questions_select_staff on public.questions
  for select to authenticated using ((select app.is_staff()));
create policy question_options_select_staff on public.question_options
  for select to authenticated using ((select app.is_staff()));
create policy question_keys_select_staff on public.question_keys
  for select to authenticated using ((select app.is_staff()));

-- ---------------------------------------------------------------- writing

-- Validation failures raise SQLSTATE 22023 with a short reason code as the
-- message; the app server passes the code to the UI, which words it in Thai.
create function app.fail(p_reason text, p_state text default '22023')
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception '%', p_reason using errcode = p_state;
end;
$$;

-- Inserts or replaces one question with its options and key.
create function app.write_question(p_id uuid, p_owner uuid, p_subject_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id      uuid := p_id;
  v_type    text := p ->> 'type';
  v_stem    text := btrim(coalesce(p ->> 'stem', ''));
  v_points  numeric := coalesce((p ->> 'points')::numeric, 1);
  v_options jsonb := coalesce(p -> 'options', '[]'::jsonb);
  v_tags    text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'tags', '[]'::jsonb))), '{}');
  v_correct uuid;
  v_opt     jsonb;
  v_pos     int := 0;
  v_opt_id  uuid;
begin
  if v_type is null or v_type not in ('mcq', 'essay') then perform app.fail('QUESTION_TYPE_INVALID'); end if;
  if v_stem = '' then perform app.fail('QUESTION_STEM_EMPTY'); end if;
  if char_length(v_stem) > 10000 then perform app.fail('QUESTION_STEM_TOO_LONG'); end if;
  if v_points <= 0 or v_points > 100 then perform app.fail('QUESTION_POINTS_INVALID'); end if;
  if not exists (select 1 from public.subjects s where s.id = p_subject_id and s.is_active) then
    perform app.fail('SUBJECT_NOT_FOUND');
  end if;

  if v_type = 'mcq' then
    if jsonb_typeof(v_options) <> 'array' or jsonb_array_length(v_options) not between 2 and 6 then
      perform app.fail('QUESTION_OPTION_COUNT');
    end if;
    if exists (select 1 from jsonb_array_elements(v_options) o where btrim(coalesce(o ->> 'body', '')) = '') then
      perform app.fail('QUESTION_OPTION_EMPTY');
    end if;
    if (select count(*) from jsonb_array_elements(v_options) o where (o ->> 'is_correct')::boolean) <> 1 then
      perform app.fail('QUESTION_ANSWER_COUNT');
    end if;
  elsif jsonb_array_length(v_options) > 0 then
    perform app.fail('QUESTION_ESSAY_HAS_OPTIONS');
  end if;

  if v_id is null then
    insert into public.questions (subject_id, owner_id, type, stem, points, difficulty, tags)
    values (p_subject_id, p_owner, v_type, v_stem, v_points, (p ->> 'difficulty')::smallint, v_tags)
    returning id into v_id;
  else
    update public.questions
       set subject_id = p_subject_id, type = v_type, stem = v_stem, points = v_points,
           difficulty = (p ->> 'difficulty')::smallint, tags = v_tags,
           revision = revision + 1, updated_at = now()
     where id = v_id;
    delete from public.question_keys where question_id = v_id;
    delete from public.question_options where question_id = v_id;
  end if;

  for v_opt in select * from jsonb_array_elements(v_options) loop
    v_pos := v_pos + 1;
    insert into public.question_options (question_id, body, position)
    values (v_id, btrim(v_opt ->> 'body'), v_pos)
    returning id into v_opt_id;
    if (v_opt ->> 'is_correct')::boolean then v_correct := v_opt_id; end if;
  end loop;

  insert into public.question_keys (question_id, correct_option_id, model_answer, rubric)
  values (v_id, v_correct,
          case when v_type = 'essay' then nullif(btrim(coalesce(p ->> 'model_answer', '')), '') end,
          case when v_type = 'essay' then nullif(btrim(coalesce(p ->> 'rubric', '')), '') end);

  return v_id;
end;
$$;

-- p_question: { subject_id, type, stem, points, difficulty?, tags?,
--               options?: [{ body, is_correct }], model_answer?, rubric? }
create function public.save_question(p_id uuid, p_question jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_owner uuid;
  v_arch  boolean;
  v_id    uuid;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;

  if p_id is not null then
    select q.owner_id, q.is_archived into v_owner, v_arch from public.questions q where q.id = p_id for update;
    if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;
    if v_owner <> v_uid and not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;
    if v_arch then perform app.fail('QUESTION_ARCHIVED', '55000'); end if;
  end if;

  v_id := app.write_question(p_id, v_uid, (p_question ->> 'subject_id')::uuid, p_question);
  perform app.audit(case when p_id is null then 'question.create' else 'question.update' end,
                    'questions', v_id::text, jsonb_build_object('type', p_question ->> 'type'));
  return v_id;
end;
$$;

-- All-or-nothing import of up to 200 questions into one subject.
create function public.import_questions(p_subject_id uuid, p_questions jsonb)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ids uuid[] := '{}';
  v_q   jsonb;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) not between 1 and 200 then
    perform app.fail('IMPORT_SIZE');
  end if;

  for v_q in select * from jsonb_array_elements(p_questions) loop
    v_ids := v_ids || app.write_question(null, v_uid, p_subject_id, v_q);
  end loop;

  perform app.audit('question.import', 'subjects', p_subject_id::text,
                    jsonb_build_object('count', cardinality(v_ids)));
  return v_ids;
end;
$$;

-- Questions are never deleted (exam versions refer to them); they are archived.
create function public.archive_question(p_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if not app.is_staff() then perform app.fail('FORBIDDEN', '42501'); end if;
  select q.owner_id into v_owner from public.questions q where q.id = p_id for update;
  if not found then perform app.fail('NOT_FOUND', 'P0002'); end if;
  if v_owner <> (select auth.uid()) and not app.is_admin() then perform app.fail('FORBIDDEN', '42501'); end if;

  update public.questions set is_archived = p_archived, updated_at = now() where id = p_id;
  perform app.audit(case when p_archived then 'question.archive' else 'question.restore' end, 'questions', p_id::text);
end;
$$;

grant execute on function
  public.save_question(uuid, jsonb),
  public.import_questions(uuid, jsonb),
  public.archive_question(uuid, boolean)
to authenticated;
