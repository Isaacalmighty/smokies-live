-- Smokies Live update 8: notifications on any phone or computer, straight from the website
-- (no app store needed), plus automatic weather warnings near home.
-- Paste into Supabase > SQL Editor > New query, then Run. Safe to run again.

-- 1. Website subscriptions live in the same devices table as the phone app's.
alter table public.devices add column if not exists sub jsonb;      -- the browser's push subscription (web only)
alter table public.devices drop constraint if exists devices_platform_check;
alter table public.devices add constraint devices_platform_check check (platform in ('ios', 'android', 'web'));

create or replace function public.register_web_push(p_sub jsonb, p_lng double precision default null,
  p_lat double precision default null, p_topics text[] default '{alerts}')
returns void language plpgsql security definer set search_path = public as $$
declare ep text := p_sub->>'endpoint';
begin
  if ep is null or ep !~ '^https://' or length(ep) > 1000 or p_sub->'keys'->>'p256dh' is null or p_sub->'keys'->>'auth' is null then
    raise exception 'bad subscription';
  end if;
  insert into public.devices (token, platform, sub, user_id, lng, lat, topics)
  values (ep, 'web', jsonb_build_object('endpoint', ep, 'keys', p_sub->'keys'), auth.uid(),
    round(p_lng::numeric, 3), round(p_lat::numeric, 3), coalesce(p_topics, '{alerts}'))
  on conflict (token) do update set
    sub = excluded.sub,
    user_id = coalesce(auth.uid(), public.devices.user_id),
    lng = coalesce(excluded.lng, public.devices.lng),
    lat = coalesce(excluded.lat, public.devices.lat),
    topics = excluded.topics,
    seen_at = now();
end $$;
revoke all on function public.register_web_push(jsonb, double precision, double precision, text[]) from public;
grant execute on function public.register_web_push(jsonb, double precision, double precision, text[]) to anon, authenticated;

-- turning notifications off (only someone holding the browser's private address can do this)
create or replace function public.unregister_web_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.devices where token = p_endpoint and platform = 'web';
$$;
revoke all on function public.unregister_web_push(text) from public;
grant execute on function public.unregister_web_push(text) to anon, authenticated;

-- the device tokens table allowed 400 characters; browser addresses can be longer
create or replace function public.register_device(p_token text, p_platform text, p_lng double precision default null,
  p_lat double precision default null, p_topics text[] default '{alerts}')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 400 then raise exception 'bad token'; end if;
  if p_platform not in ('ios', 'android') then raise exception 'bad platform'; end if;
  insert into public.devices (token, platform, user_id, lng, lat, topics)
  values (p_token, p_platform, auth.uid(), round(p_lng::numeric, 3), round(p_lat::numeric, 3), coalesce(p_topics, '{alerts}'))
  on conflict (token) do update set
    platform = excluded.platform,
    user_id = coalesce(auth.uid(), public.devices.user_id),
    lng = coalesce(excluded.lng, public.devices.lng),
    lat = coalesce(excluded.lat, public.devices.lat),
    topics = excluded.topics,
    seen_at = now();
end $$;

-- 2. The push function keeps its own signing keys here (it makes them itself the first time).
--    Nobody can read this table from the app.
create table if not exists public.push_config (k text primary key, v text not null, created_at timestamptz not null default now());
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

-- 3. Weather warnings already sent, so nobody gets the same one twice.
create table if not exists public.pushed_alerts (id text primary key, event text, sent int not null default 0, created_at timestamptz not null default now());
alter table public.pushed_alerts enable row level security;
revoke all on public.pushed_alerts from anon, authenticated;

-- 4. Every 5 minutes the push function checks the National Weather Service for new warnings
--    and sends them to people whose home is inside the warned area.
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ begin perform cron.unschedule('smokies-weather-push'); exception when others then null; end $$;
select cron.schedule('smokies-weather-push', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/send-push',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"check_alerts": true}'::jsonb,
    timeout_milliseconds := 20000);
  delete from public.pushed_alerts where created_at < now() - interval '14 days';
$job$);
