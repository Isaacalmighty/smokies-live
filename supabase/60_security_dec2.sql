-- Smokies Live update 60: safety check of 12/2.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Run it after every earlier update. The last line says END OF 60.
--
-- What it fixes:
--  1. Notification sign-ups. Until now anyone, even without an account, could add as many fake
--     "phones" to the notifications list as they liked. A flood of fake ones would make the
--     7:30 AM note and weather warnings slow to go out (or time out) for real people, and website
--     sign-ups could point at any web address, so our server would send to a stranger's site.
--     Now: website sign-ups must come from a real browser push service (Google, Mozilla, Apple,
--     Microsoft), signed-out sign-ups are capped at 300 new ones an hour across the whole app,
--     and one account keeps at most 15 phones and browsers (the oldest drop off).
--  2. "I'm going" plans only keep normal web links (http or https), never links that run code.
--  3. Clears out any website sign-ups already in the list that don't go to a real push service.

-- 1. website notifications
create or replace function public.register_web_push(p_sub jsonb, p_lng double precision default null, p_lat double precision default null, p_topics text[] default '{alerts}')
returns void language plpgsql security definer set search_path = public as $$
declare ep text := p_sub->>'endpoint';
begin
  if ep is null or length(ep) > 1000 or p_sub->'keys'->>'p256dh' is null or p_sub->'keys'->>'auth' is null
     or ep !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/' then
    raise exception 'bad subscription';
  end if;
  if not exists (select 1 from public.devices where token = ep) then
    perform public.device_flood_check();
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
  perform public.device_trim();
end $$;

-- phone app notifications
create or replace function public.register_device(p_token text, p_platform text, p_lng double precision default null, p_lat double precision default null, p_topics text[] default '{alerts}')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 400 or p_token !~ '^[A-Za-z0-9:_.-]+$' then raise exception 'bad token'; end if;
  if p_platform not in ('ios', 'android') then raise exception 'bad platform'; end if;
  if not exists (select 1 from public.devices where token = p_token) then
    perform public.device_flood_check();
  end if;
  insert into public.devices (token, platform, user_id, lng, lat, topics)
  values (p_token, p_platform, auth.uid(), round(p_lng::numeric, 3), round(p_lat::numeric, 3), coalesce(p_topics, '{alerts}'))
  on conflict (token) do update set
    platform = excluded.platform,
    user_id = coalesce(auth.uid(), public.devices.user_id),
    lng = coalesce(excluded.lng, public.devices.lng),
    lat = coalesce(excluded.lat, public.devices.lat),
    topics = excluded.topics,
    seen_at = now();
  perform public.device_trim();
end $$;

-- a brand-new sign-up: signed-out ones share 300 an hour; an account can add 20 an hour
create or replace function public.device_flood_check() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if (select count(*) from public.devices where user_id is null and created_at > now() - interval '1 hour') >= 300 then
      raise exception 'Too many sign-ups right now. Try again in a little while.';
    end if;
  elsif (select count(*) from public.devices where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many sign-ups right now. Try again in a little while.';
  end if;
end $$;

-- one account keeps its 15 most recently used phones and browsers
create or replace function public.device_trim() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  delete from public.devices where user_id = auth.uid() and token in (
    select token from public.devices where user_id = auth.uid() order by seen_at desc offset 15);
end $$;

revoke all on function public.device_flood_check() from public, anon, authenticated;
revoke all on function public.device_trim() from public, anon, authenticated;
grant execute on function public.register_web_push(jsonb, double precision, double precision, text[]) to anon, authenticated;
grant execute on function public.register_device(text, text, double precision, double precision, text[]) to anon, authenticated;

-- 2. "I'm going" links: https only (existing rows are left alone)
alter table public.event_going drop constraint if exists event_going_link_https;
alter table public.event_going add constraint event_going_link_https check (link is null or link = '' or link ~ '^https?://') not valid;

-- 3. tidy: website sign-ups that don't go to a real push service
delete from public.devices where platform = 'web'
  and token !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/';

select 'Update 60 is on: notification sign-ups are limited and checked.' as done;
-- END OF 60
