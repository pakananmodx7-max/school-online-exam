-- 0001: extensions, private schema, locked-down default privileges, request helpers.

create extension if not exists pgcrypto with schema extensions;

-- `app` holds helpers and private tables. It is not exposed by the Data API.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- Nothing created in `public` from here on is reachable through the Data API
-- unless a migration grants it explicitly.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated, service_role;
alter default privileges for role postgres
  revoke execute on functions from public;
alter default privileges for role postgres in schema app
  revoke execute on functions from public;

-- Request metadata. The app server forwards the browser's address and user agent
-- in x-exam-client-* headers. These values are informational (a caller talking to
-- the Data API directly can set them), so nothing is ever authorized on them.
create function app.request_header(p_name text)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(
    (nullif(current_setting('request.headers', true), '')::jsonb) ->> lower(p_name),
    ''
  );
$$;

create function app.client_ip()
returns inet
language plpgsql
stable
set search_path = ''
as $$
declare
  v text := app.request_header('x-exam-client-ip');
begin
  if v is null then
    return null;
  end if;
  return v::inet;
exception when others then
  return null;
end;
$$;

create function app.client_ua()
returns text
language sql
stable
set search_path = ''
as $$
  select left(app.request_header('x-exam-client-ua'), 400);
$$;

grant execute on function app.request_header(text), app.client_ip(), app.client_ua()
  to authenticated, service_role;
