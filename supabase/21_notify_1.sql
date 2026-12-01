-- Smokies Live update 21, part 1 of 3: notifications that bring people back (safety rules first).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then do parts 2 and 3 the same way.
-- Safe to run again. If Supabase shows "Potential issues detected", press "Run without RLS".
-- Needs updates 5 (notifications), 10 (friends), 16 (events) and 20 (report and block) first.
--
-- Every notification now passes one gate before it is saved, so nobody can use the app to pester someone:
--  * never from someone you blocked (or who blocked you), never from a banned account, never to yourself
--  * at most 20 from the same person to you in an hour, and the same thing only once a day
--    (liking, unliking and liking again doesn't buzz you twice)
--  * a new friend post from the same friend at most once every 6 hours
--  * at most 300 from one account in 10 minutes in total, so a spammer can't flood everyone
--  * messages keep their own limits (30 a minute, one unread line per chat)
-- Likes, friend posts, friends going to events and new family members wait quietly overnight
-- (10 PM to 7 AM Eastern) and come as one "Good morning" note at 8 AM instead.

-- new columns: everyone who did the same thing (so "Sam and 2 others" counts people, not taps),
-- and which event it is about
alter table public.notifications add column if not exists actors uuid[];
alter table public.notifications add column if not exists ref text check (char_length(ref) <= 120);
create index if not exists notifications_actor_idx on public.notifications (actor, created_at desc);
create index if not exists notifications_unpushed_idx on public.notifications (created_at) where pushed_at is null;

-- three new kinds, added to whatever list is there now (so other updates' kinds are kept)
do $$
declare def text; kinds text[];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'public.notifications'::regclass;
  -- (the saved rule looks like  kind = ANY ('{like,comment,...}'::text[]) , so take every lower-case word but those two)
  kinds := coalesce((select array_agg(m[1]) from regexp_matches(coalesce(def, ''), '([a-z_]+)', 'g') m where m[1] not in ('kind', 'text')), '{}');
  kinds := array(select distinct unnest(kinds || array['like', 'comment', 'dm', 'group_post', 'group_join', 'tag', 'group_msg',
    'friend_request', 'friend_accept', 'friend_post', 'event_friends', 'event_soon']));
  execute 'alter table public.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

-- may "actor" send "who" a notification at all?
create or replace function public.notify_ok(who uuid, actor uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if who is null then return false; end if;
  if actor is null then return true; end if;  -- the app itself (event reminders)
  if actor = who then return false; end if;
  if exists (select 1 from public.blocks where (blocker = who and blocked = actor) or (blocker = actor and blocked = who)) then return false; end if;
  if exists (select 1 from public.bans where user_id = actor) then return false; end if;
  return true;
end $$;
revoke all on function public.notify_ok(uuid, uuid) from public, anon, authenticated;

create or replace function public.notify_gate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.notify_ok(new.user_id, new.actor) then return null; end if;
  if new.actors is null and new.actor is not null then new.actors := array[new.actor]; end if;
  if new.actor is null or new.kind in ('dm', 'group_msg') then return new; end if;
  -- one person to you: 20 an hour
  if (select count(*) from public.notifications where actor = new.actor and user_id = new.user_id
      and created_at > now() - interval '1 hour') >= 20 then return null; end if;
  -- one person to everyone: 300 in 10 minutes
  if (select count(*) from public.notifications where actor = new.actor
      and created_at > now() - interval '10 minutes') >= 300 then return null; end if;
  -- the same thing again within a day (a like after an unlike, going/not going/going, friend request loops)
  if new.kind in ('like', 'event_friends', 'group_join', 'friend_request', 'friend_accept', 'repost', 'tag') and exists (
      select 1 from public.notifications where user_id = new.user_id and kind = new.kind
        and (actor = new.actor or new.actor = any(actors))
        and post_id is not distinct from new.post_id and ref is not distinct from new.ref
        and group_id is not distinct from new.group_id and created_at > now() - interval '1 day') then return null; end if;
  -- the same friend's new posts: once every 6 hours
  if new.kind = 'friend_post' and exists (select 1 from public.notifications where user_id = new.user_id and actor = new.actor
      and kind = 'friend_post' and created_at > now() - interval '6 hours') then return null; end if;
  return new;
end $$;
drop trigger if exists a_notify_gate on public.notifications;
create trigger a_notify_gate before insert on public.notifications for each row execute function public.notify_gate();

-- hand a notification to the push function (the function itself checks it is real and sends it once)
create or replace function public.push_now(nid bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/send-push',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object('notification_id', nid),
    timeout_milliseconds := 8000);
exception when others then null; -- push is a bonus: never block the like, comment or message
end $$;
revoke all on function public.push_now(bigint) from public, anon, authenticated;

-- the quiet kinds wait overnight (Eastern time) for the 8 AM "Good morning" note
create or replace function public.quiet_now(k text, at timestamptz default now()) returns boolean
language sql stable as $$
  select k in ('like', 'friend_post', 'event_friends', 'group_join', 'repost')
    and extract(hour from at at time zone 'America/New_York') not between 7 and 21;
$$;

create or replace function public.push_notification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.quiet_now(new.kind) then perform public.push_now(new.id); end if;
  return new;
end $$;
drop trigger if exists on_notification_push on public.notifications;
create trigger on_notification_push after insert on public.notifications for each row execute function public.push_notification();

-- 8 AM Eastern (the job runs at both 12:00 and 13:00 UTC so daylight saving doesn't matter;
-- the push function only sends during the 8 o'clock hour, and only what wasn't sent yet)
do $$ begin perform cron.unschedule('smokies-good-morning'); exception when others then null; end $$;
select cron.schedule('smokies-good-morning', '0 12,13 * * *', $job$
  select net.http_post(url := 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/send-push',
    headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"morning": true}'::jsonb, timeout_milliseconds := 30000);
$job$);

select 'Part 1 of 3 done. Now run part 2.' as result;
