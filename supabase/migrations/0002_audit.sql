-- 0002: append-only audit log.

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  actor_role  text,
  action      text not null,
  entity_type text not null,
  entity_id   text,
  detail      jsonb not null default '{}'::jsonb,
  ip          inet,
  user_agent  text,
  created_at  timestamptz not null default now()
);

create index audit_logs_created_at_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx     on public.audit_logs (entity_type, entity_id);
create index audit_logs_actor_idx      on public.audit_logs (actor_id, created_at desc);

alter table public.audit_logs enable row level security;

-- Append-only: enforced for every role, including service_role and the table owner.
create function app.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only (% is not allowed)', tg_table_name, tg_op
    using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update_delete
  before update or delete on public.audit_logs
  for each row execute function app.forbid_change();

create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function app.forbid_change();

-- Single writer used by every other function and trigger.
create function app.audit(
  p_action      text,
  p_entity_type text,
  p_entity_id   text,
  p_detail      jsonb default '{}'::jsonb,
  p_actor_id    uuid default null,
  p_actor_role  text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce(p_actor_id, (select auth.uid()));
  v_role  text := p_actor_role;
begin
  if v_role is null and v_actor is not null then
    select p.role into v_role from public.profiles p where p.id = v_actor;
  end if;
  if v_role is null then
    v_role := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                       (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role',
                       'system');
  end if;

  insert into public.audit_logs
    (actor_id, actor_role, action, entity_type, entity_id, detail, ip, user_agent)
  values
    (v_actor, v_role, p_action, p_entity_type, p_entity_id,
     coalesce(p_detail, '{}'::jsonb), app.client_ip(), app.client_ua());
end;
$$;
-- Not callable through the API: only other definer functions and triggers use it.

-- Generic row-change trigger. TG_ARGV[0] = comma-separated key columns (default 'id').
create function app.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  jsonb := to_jsonb(coalesce(new, old));
  v_keys text[] := string_to_array(coalesce(tg_argv[0], 'id'), ',');
  v_id   text;
  v_detail jsonb;
begin
  select string_agg(v_row ->> k, ':' order by ord)
    into v_id
    from unnest(v_keys) with ordinality as t(k, ord);

  if tg_op = 'INSERT' then
    v_detail := jsonb_build_object('new', to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    if to_jsonb(new) = to_jsonb(old) then
      return null;
    end if;
    v_detail := jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new));
  else
    v_detail := jsonb_build_object('old', to_jsonb(old));
  end if;

  perform app.audit(tg_table_name || '.' || lower(tg_op), tg_table_name, v_id, v_detail);
  return null;
end;
$$;
