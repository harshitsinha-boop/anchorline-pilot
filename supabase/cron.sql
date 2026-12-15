-- Scheduler for the Anchorline pilot. Run once in the Supabase SQL editor, after the app is deployed.
-- It is safe to run again: scheduling a job under an existing name replaces it.
--
-- STEP 1. Store the two secrets in Supabase Vault (never in this file). `npm run start-timer` does it from .env.local,
-- before or after the steps below. Or run these two lines by hand with your own values and do not save them anywhere:
--   select vault.create_secret('https://YOUR-APP.vercel.app', 'app_base_url');
--   select vault.create_secret('YOUR-CRON-SECRET', 'cron_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- STEP 2. One function reads the secrets at call time, so they never appear in cron.job.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.anchorline_tick(src text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare base text; token text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'app_base_url';
  select decrypted_secret into token from vault.decrypted_secrets where name = 'cron_secret';
  if base is null or token is null then raise exception 'Vault needs app_base_url and cron_secret'; end if;
  return net.http_post(
    url := rtrim(base, '/') || '/api/tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || token, 'x-tick-source', src),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
end $$;
revoke all on function private.anchorline_tick(text) from public, anon, authenticated;

-- STEP 3. Jobs. Times are UTC. The app works out New York time itself, so a clock change needs no edit here.
select cron.schedule('anchorline-tick', '*/5 * * * *', $$select private.anchorline_tick('supabase')$$);
-- Every minute from 13:30 to 14:45 UTC: the report, the opening orders and the first stop checks.
select cron.schedule('anchorline-tick-fast', '30-59 13 * * 1-5', $$select private.anchorline_tick('supabase-fast')$$);
select cron.schedule('anchorline-tick-fast-2', '0-45 14 * * 1-5', $$select private.anchorline_tick('supabase-fast')$$);
-- Cron keeps its history for ever unless told otherwise.
select cron.schedule('anchorline-cleanup', '17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- STEP 4. Check after five minutes:
--   select jobname, schedule, active from cron.job where jobname like 'anchorline-%';
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 10;
--   select status_code, created from net._http_response order by created desc limit 10;
