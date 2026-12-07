-- 0007: every minute, submit attempts whose time ran out while nobody was
--       connected. Every student function also does this for its own attempt,
--       so this job is a backstop, not the mechanism the rules depend on.

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('finalize-expired-attempts', '* * * * *', 'select public.finalize_expired_attempts()');
exception when others then
  raise notice 'pg_cron is not available here (%); expired attempts are still closed on access', sqlerrm;
end;
$$;
