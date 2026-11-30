-- Smokies Live update 10: refresh fires, road closures and other live feeds every 10 minutes, reliably.
-- GitHub only runs its own timer every few hours, so the database starts the feed job itself.
-- First save your GitHub key in Supabase Vault with the name github_feeds_token.
-- Then paste all of this into Supabase > SQL Editor > New query, and press Run. Safe to run again.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create or replace function public.kick_feeds() returns bigint language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_feeds_token' limit 1;
  if tok is null then return null; end if;
  return net.http_post(
    url := 'https://api.github.com/repos/Isaacalmighty/smokies-live/actions/workflows/feeds.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Accept', 'application/vnd.github+json',
                                  'X-GitHub-Api-Version', '2022-11-28', 'User-Agent', 'smokies-live-db', 'Content-Type', 'application/json'),
    body := '{"ref":"main"}'::jsonb, timeout_milliseconds := 20000);
end $$;
revoke all on function public.kick_feeds() from public, anon, authenticated;
do $$ begin perform cron.unschedule('smokies-feeds'); exception when others then null; end $$;
select cron.schedule('smokies-feeds', '*/10 * * * *', $job$ select public.kick_feeds() $job$);
select case when public.kick_feeds() is null then 'Key not found: save it in Vault as github_feeds_token, then run this again'
            else 'All set: the feeds now refresh every 10 minutes' end as result;
