-- Smokies Live: ALL database updates in one paste (2, 3, push, 4 news, 5 videos/messages/notifications, 6 tags, 7 family locations).
-- Supabase > SQL Editor > New query > paste everything > Run. Safe to run again, even if you ran some before.
-- Needs the base setup.sql to have been run once (you did that when sign-in started working).

-- ================================================================ 02_report_votes.sql
-- Smokies Live update 2: "Still there" / "Cleared" answers on community reports.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
create table if not exists public.report_votes (
  post_id uuid not null references public.posts on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  vote text not null check (vote in ('still', 'cleared')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists report_votes_post_idx on public.report_votes (post_id);
alter table public.report_votes enable row level security;
drop policy if exists "votes readable" on public.report_votes;
create policy "votes readable" on public.report_votes for select using (true);
drop policy if exists "vote as yourself" on public.report_votes;
create policy "vote as yourself" on public.report_votes for insert with check (auth.uid() = user_id);
drop policy if exists "change own vote" on public.report_votes;
create policy "change own vote" on public.report_votes for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "remove own vote" on public.report_votes;
create policy "remove own vote" on public.report_votes for delete using (auth.uid() = user_id);
grant select on public.report_votes to anon, authenticated;
grant insert, update, delete on public.report_votes to authenticated;
do $$ begin alter publication supabase_realtime add table public.report_votes; exception when duplicate_object then null; end $$;

-- ================================================================ 03_groups.sql
-- Smokies Live update 3: private groups (families, friends, neighborhoods).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
--
-- How privacy works: a post with a group_id can only be read by members of that group.
-- The database enforces it (row level security), so it holds no matter what app or tool asks.
-- Comments, likes and report answers on a group post are just as private, and group photos
-- live in a private storage bucket that only members can open.

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  emoji text not null default '🏕️' check (char_length(emoji) <= 8),
  color text not null default '#3f8f4f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  invite_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  created_by uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user_idx on public.group_members (user_id);

alter table public.posts add column if not exists group_id uuid references public.groups on delete cascade;
create index if not exists posts_group_idx on public.posts (group_id, created_at desc);

-- membership checks run with owner rights so policies can use them without looping back into themselves
create or replace function public.is_member(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid());
$$;
create or replace function public.is_owner(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid() and role = 'owner');
$$;

-- whoever creates a group becomes its owner
create or replace function public.handle_new_group() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.group_members (group_id, user_id, role) values (new.id, new.created_by, 'owner') on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_group_created on public.groups;
create trigger on_group_created after insert on public.groups for each row execute function public.handle_new_group();

-- create a group and become its owner in one step
create or replace function public.create_group(gname text, gemoji text default '🏕️', gcolor text default '#3f8f4f') returns public.groups
language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select count(*) from public.groups where created_by = auth.uid()) >= 20 then raise exception 'You have made the most groups allowed'; end if;
  insert into public.groups (name, emoji, color, created_by) values (trim(gname), coalesce(gemoji, '🏕️'), coalesce(gcolor, '#3f8f4f'), auth.uid()) returning * into g;
  return g;
end $$;

-- join with an invite code (people outside a group can't look groups up any other way)
create or replace function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from public.groups where invite_code = upper(trim(code));
  if g.id is null then raise exception 'No group has that code'; end if;
  if (select count(*) from public.group_members where group_id = g.id) >= 200 then raise exception 'That group is full'; end if;
  insert into public.group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

-- owners can retire an invite code (old links stop working)
create or replace function public.new_invite_code(gid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
begin
  if not public.is_owner(gid) then raise exception 'Only the group owner can do that'; end if;
  update public.groups set invite_code = c where id = gid;
  return c;
end $$;

revoke all on function public.create_group(text, text, text) from public, anon;
grant execute on function public.create_group(text, text, text) to authenticated;
revoke all on function public.join_group(text) from public, anon;
revoke all on function public.new_invite_code(uuid) from public, anon;
grant execute on function public.join_group(text) to authenticated;
grant execute on function public.new_invite_code(uuid) to authenticated;
grant execute on function public.is_member(uuid) to anon, authenticated;
grant execute on function public.is_owner(uuid) to anon, authenticated;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;

drop policy if exists "members see their groups" on public.groups;
create policy "members see their groups" on public.groups for select using (public.is_member(id));
drop policy if exists "create a group" on public.groups;
create policy "create a group" on public.groups for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "owners edit groups" on public.groups;
create policy "owners edit groups" on public.groups for update using (public.is_owner(id)) with check (public.is_owner(id));
drop policy if exists "owners delete groups" on public.groups;
create policy "owners delete groups" on public.groups for delete using (public.is_owner(id));

drop policy if exists "members see members" on public.group_members;
create policy "members see members" on public.group_members for select using (public.is_member(group_id));
drop policy if exists "leave or remove" on public.group_members;
create policy "leave or remove" on public.group_members for delete using (user_id = auth.uid() or (public.is_owner(group_id) and role <> 'owner'));
-- no insert policy on purpose: people join only through join_group() or by creating a group

-- posts: public posts as before; group posts only for members
drop policy if exists "posts readable" on public.posts;
create policy "posts readable" on public.posts for select using (
  case when group_id is null then (not hidden or auth.uid() = user_id) else public.is_member(group_id) end);
drop policy if exists "post as yourself" on public.posts;
create policy "post as yourself" on public.posts for insert with check (
  auth.uid() = user_id and hidden = false and (group_id is null or public.is_member(group_id)));
drop policy if exists "edit own posts" on public.posts;
create policy "edit own posts" on public.posts for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id and hidden = false and (group_id is null or public.is_member(group_id)));
drop policy if exists "group owners remove posts" on public.posts;
create policy "group owners remove posts" on public.posts for delete using (group_id is not null and public.is_owner(group_id));

-- likes, comments and report answers follow the post: if you can't see the post, you can't see or add them
drop policy if exists "likes readable" on public.likes;
create policy "likes readable" on public.likes for select using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "like as yourself" on public.likes;
create policy "like as yourself" on public.likes for insert with check (auth.uid() = user_id and exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "comments readable" on public.comments;
create policy "comments readable" on public.comments for select using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "comment as yourself" on public.comments;
create policy "comment as yourself" on public.comments for insert with check (auth.uid() = user_id and exists (select 1 from public.posts p where p.id = post_id));
do $$ begin
  if to_regclass('public.report_votes') is not null then
    execute 'drop policy if exists "votes readable" on public.report_votes';
    execute 'create policy "votes readable" on public.report_votes for select using (exists (select 1 from public.posts p where p.id = post_id))';
    execute 'drop policy if exists "vote as yourself" on public.report_votes';
    execute 'create policy "vote as yourself" on public.report_votes for insert with check (auth.uid() = user_id and exists (select 1 from public.posts p where p.id = post_id))';
  end if;
end $$;

-- the feed view gains group_id (it reads through the policies above, so group posts stay private)
drop view if exists public.post_feed;
create view public.post_feed with (security_invoker = on) as
  select p.*, pr.handle, pr.name, pr.avatar_url,
    (select count(*) from public.likes l where l.post_id = p.id)::int as like_count,
    (select count(*) from public.comments c where c.post_id = p.id)::int as comment_count
  from public.posts p join public.profiles pr on pr.id = p.user_id;
grant select on public.post_feed to anon, authenticated;

grant select, insert, update, delete on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;
revoke insert, update on public.group_members from anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.group_members; exception when duplicate_object then null; end $$;

-- private photo bucket: files live at {group_id}/{name}.jpg and only members can open or add them
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-photos', 'group-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 8388608, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
drop policy if exists "group photos for members" on storage.objects;
create policy "group photos for members" on storage.objects for select to authenticated
  using (bucket_id = 'group-photos' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "members add group photos" on storage.objects;
create policy "members add group photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'group-photos' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "remove own group photos" on storage.objects;
create policy "remove own group photos" on storage.objects for delete to authenticated
  using (bucket_id = 'group-photos' and (owner = auth.uid() or public.is_owner(((storage.foldername(name))[1])::uuid)));

-- ================================================================ 03_push.sql
-- Smokies Live: phone app neighbor alerts (push notifications).
-- Paste into Supabase > SQL Editor > New query, then Run. Safe to run again.

create table if not exists public.devices (
  token text primary key,                                   -- APNs (iOS) or FCM (Android) device token
  platform text not null check (platform in ('ios', 'android')),
  user_id uuid references auth.users on delete cascade,     -- null until the person signs in
  lng double precision check (lng between -180 and 180),    -- rough area (3 decimals, about 100 m) for local alerts
  lat double precision check (lat between -90 and 90),
  topics text[] not null default '{alerts}',
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index if not exists devices_user_idx on public.devices (user_id);

-- Nobody reads or writes the table directly from the app; only the function below and the server.
alter table public.devices enable row level security;
revoke all on public.devices from anon, authenticated;

create or replace function public.register_device(p_token text, p_platform text, p_lng double precision default null,
  p_lat double precision default null, p_topics text[] default '{alerts}')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_token is null or length(p_token) < 20 or length(p_token) > 400 then raise exception 'bad token'; end if;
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
revoke all on function public.register_device(text, text, double precision, double precision, text[]) from public;
grant execute on function public.register_device(text, text, double precision, double precision, text[]) to anon, authenticated;

-- ================================================================ 04_news.sql
-- Smokies Live update 4: local news straight into the feed, refreshed every 5 minutes.
-- First deploy the "news" Edge Function (see supabase/functions/news/index.ts), then paste all of
-- this into Supabase > SQL Editor > New query and press Run. Safe to run again.

create table if not exists public.news_items (
  id text primary key,                       -- normalized headline, so the same story from two feeds is one post
  source text not null,
  title text not null,
  summary text,
  link text,
  img text,
  published timestamptz not null default now(),
  place jsonb,                               -- {name, lng, lat, kind} where the story happens, when we can tell
  seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists news_items_published_idx on public.news_items (published desc);
-- section label (Safety, Weather, Roads, Outdoors...) and byline, for the news page
alter table public.news_items add column if not exists cat text;
alter table public.news_items add column if not exists author text;

alter table public.news_items enable row level security;
drop policy if exists "news readable" on public.news_items;
create policy "news readable" on public.news_items for select using (true);
-- no insert/update policies: only the news function (server key) writes here
grant select on public.news_items to anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.news_items; exception when duplicate_object then null; end $$;

-- run the collector every 5 minutes
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ begin perform cron.unschedule('smokies-news'); exception when others then null; end $$;
select cron.schedule('smokies-news', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/news',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$job$);

-- and once right now, so the feed fills without waiting
select net.http_post(url := 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/news', headers := '{"Content-Type": "application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 60000);

-- ================================================================ 05_videos_messages.sql
-- Smokies Live update 5: video posts, direct messages, notifications, and storage clean-up.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- (Or run ALL_UPDATES.sql, which includes this file and every earlier update in order.)

------------------------------------------------------------------------------------------------
-- 1. VIDEOS
-- A video post is a normal post with a cover photo in image_url and the clip in video_url.
-- Clips are shrunk on the phone to 720p and at most 60 seconds (about 15 MB), so the free
-- 1 GB of storage holds hundreds of them. video_meta keeps {dur, w, h} so a full-screen
-- swipeable "reels" feed can pick vertical clips later. Group videos live in the private
-- group-photos bucket, so only members can play them.
------------------------------------------------------------------------------------------------
alter table public.posts add column if not exists video_url text;
alter table public.posts add column if not exists video_meta jsonb;
alter table public.posts drop constraint if exists posts_video_url_check;
alter table public.posts add constraint posts_video_url_check
  check (video_url is null or video_url like 'gp:%' or video_url like 'https://%');
create index if not exists posts_video_idx on public.posts (created_at desc) where video_url is not null;

-- the feed view picks up the new columns (it still reads through the privacy rules)
drop view if exists public.post_feed;
create view public.post_feed with (security_invoker = on) as
  select p.*, pr.handle, pr.name, pr.avatar_url,
    (select count(*) from public.likes l where l.post_id = p.id)::int as like_count,
    (select count(*) from public.comments c where c.post_id = p.id)::int as comment_count
  from public.posts p join public.profiles pr on pr.id = p.user_id;
grant select on public.post_feed to anon, authenticated;

-- both photo buckets take short videos now, 25 MB per file at most
update storage.buckets
  set file_size_limit = 26214400,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
  where id in ('photos', 'group-photos');

------------------------------------------------------------------------------------------------
-- 2. DIRECT MESSAGES (one-to-one)
-- Only the two people in a conversation can read it; the database enforces that.
-- Anyone can be blocked, and a block stops new messages both ways.
------------------------------------------------------------------------------------------------
create table if not exists public.dm_threads (
  id uuid primary key default gen_random_uuid(),
  a uuid not null references public.profiles on delete cascade,   -- the smaller id of the two
  b uuid not null references public.profiles on delete cascade,
  last_at timestamptz not null default now(),
  last_text text,
  last_from uuid,
  a_read timestamptz not null default now(),
  b_read timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (a < b), unique (a, b)
);
create index if not exists dm_threads_a_idx on public.dm_threads (a, last_at desc);
create index if not exists dm_threads_b_idx on public.dm_threads (b, last_at desc);

create table if not exists public.dm_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.dm_threads on delete cascade,
  sender uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists dm_messages_thread_idx on public.dm_messages (thread_id, created_at desc);

create table if not exists public.blocks (
  blocker uuid not null default auth.uid() references public.profiles on delete cascade,
  blocked uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

create or replace function public.in_dm(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.dm_threads where id = tid and auth.uid() in (a, b));
$$;
create or replace function public.blocked_between(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker = x and blocked = y) or (blocker = y and blocked = x));
$$;

-- open (or find) the conversation with someone
create or replace function public.start_dm(other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if other is null or other = me then raise exception 'Pick someone else to message'; end if;
  if not exists (select 1 from public.profiles where id = other) then raise exception 'That person is not here'; end if;
  if public.blocked_between(me, other) then raise exception 'You can''t message this person'; end if;
  insert into public.dm_threads (a, b) values (least(me, other), greatest(me, other)) on conflict (a, b) do nothing;
  select id into t from public.dm_threads where a = least(me, other) and b = greatest(me, other);
  return t;
end $$;

-- mark a conversation read up to now
create or replace function public.read_dm(tid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.dm_threads set a_read = now() where id = tid and a = auth.uid();
  update public.dm_threads set b_read = now() where id = tid and b = auth.uid();
  update public.notifications set read_at = now() where user_id = auth.uid() and thread_id = tid and read_at is null;
end $$;

alter table public.dm_threads enable row level security;
alter table public.dm_messages enable row level security;
alter table public.blocks enable row level security;

drop policy if exists "see your conversations" on public.dm_threads;
create policy "see your conversations" on public.dm_threads for select using (auth.uid() in (a, b));
drop policy if exists "see your messages" on public.dm_messages;
create policy "see your messages" on public.dm_messages for select using (public.in_dm(thread_id));
drop policy if exists "send as yourself" on public.dm_messages;
create policy "send as yourself" on public.dm_messages for insert to authenticated with check (
  sender = auth.uid() and public.in_dm(thread_id)
  and not exists (select 1 from public.dm_threads t where t.id = thread_id and public.blocked_between(t.a, t.b)));
drop policy if exists "unsend your own" on public.dm_messages;
create policy "unsend your own" on public.dm_messages for delete using (sender = auth.uid());
drop policy if exists "your blocks" on public.blocks;
create policy "your blocks" on public.blocks for select using (blocker = auth.uid());
drop policy if exists "block someone" on public.blocks;
create policy "block someone" on public.blocks for insert to authenticated with check (blocker = auth.uid() and blocked <> auth.uid());
drop policy if exists "unblock" on public.blocks;
create policy "unblock" on public.blocks for delete using (blocker = auth.uid());

revoke all on public.dm_threads, public.dm_messages, public.blocks from anon;
grant select on public.dm_threads to authenticated;
grant select, insert, delete on public.dm_messages to authenticated;
grant select, insert, delete on public.blocks to authenticated;
revoke all on function public.start_dm(uuid) from public, anon;
revoke all on function public.read_dm(uuid) from public, anon;
grant execute on function public.start_dm(uuid) to authenticated;
grant execute on function public.read_dm(uuid) to authenticated;
grant execute on function public.in_dm(uuid) to authenticated;
grant execute on function public.blocked_between(uuid, uuid) to authenticated;

------------------------------------------------------------------------------------------------
-- 3. NOTIFICATIONS
-- Written only by the database itself (triggers below), read only by the person they're for.
-- Likes on the same post fold into one line ("Sam and 4 others liked your post").
------------------------------------------------------------------------------------------------
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,  -- who it's for
  actor uuid references public.profiles on delete cascade,             -- who did it
  kind text not null check (kind in ('like', 'comment', 'dm', 'group_post', 'group_join')),
  post_id uuid references public.posts on delete cascade,
  thread_id uuid references public.dm_threads on delete cascade,
  group_id uuid,
  n int not null default 1,
  text text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed_at timestamptz
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists "your notifications" on public.notifications;
create policy "your notifications" on public.notifications for select using (user_id = auth.uid());
drop policy if exists "mark yours read" on public.notifications;
create policy "mark yours read" on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "clear yours" on public.notifications;
create policy "clear yours" on public.notifications for delete using (user_id = auth.uid());
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- hand a fresh notification to the phone push function (does nothing until push is set up)
create or replace function public.push_notification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform net.http_post(
      url := 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/send-push',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object('notification_id', new.id),
      timeout_milliseconds := 8000);
  exception when others then null; -- push is a bonus: never block the like, comment or message
  end;
  return new;
end $$;
drop trigger if exists on_notification_push on public.notifications;
create trigger on_notification_push after insert on public.notifications for each row execute function public.push_notification();

create or replace function public.notify_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid; nid bigint;
begin
  select user_id into owner from public.posts where id = new.post_id;
  if owner is null or owner = new.user_id then return new; end if;
  select id into nid from public.notifications where user_id = owner and kind = 'like' and post_id = new.post_id and read_at is null limit 1;
  if nid is not null then
    update public.notifications set n = n + 1, actor = new.user_id, created_at = now() where id = nid;
  else
    insert into public.notifications (user_id, actor, kind, post_id) values (owner, new.user_id, 'like', new.post_id);
  end if;
  return new;
end $$;
drop trigger if exists on_like_notify on public.likes;
create trigger on_like_notify after insert on public.likes for each row execute function public.notify_like();

create or replace function public.notify_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select user_id into owner from public.posts where id = new.post_id;
  if owner is not null and owner <> new.user_id then
    insert into public.notifications (user_id, actor, kind, post_id, text) values (owner, new.user_id, 'comment', new.post_id, left(new.body, 140));
  end if;
  return new;
end $$;
drop trigger if exists on_comment_notify on public.comments;
create trigger on_comment_notify after insert on public.comments for each row execute function public.notify_comment();

create or replace function public.on_dm_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.dm_threads; other uuid; nid bigint; recent int;
begin
  select count(*) into recent from public.dm_messages where sender = new.sender and created_at > now() - interval '1 minute';
  if recent > 30 then raise exception 'Slow down a little'; end if;
  update public.dm_threads set last_at = new.created_at, last_text = left(new.body, 120), last_from = new.sender,
    a_read = case when a = new.sender then new.created_at else a_read end,
    b_read = case when b = new.sender then new.created_at else b_read end
    where id = new.thread_id returning * into t;
  other := case when t.a = new.sender then t.b else t.a end;
  -- one unread line per conversation, so a burst of messages doesn't buzz the phone ten times
  select id into nid from public.notifications where user_id = other and kind = 'dm' and thread_id = new.thread_id and read_at is null limit 1;
  if nid is not null then
    update public.notifications set n = n + 1, text = left(new.body, 140), created_at = now() where id = nid;
  else
    insert into public.notifications (user_id, actor, kind, thread_id, text) values (other, new.sender, 'dm', new.thread_id, left(new.body, 140));
  end if;
  return new;
end $$;
drop trigger if exists on_dm_message on public.dm_messages;
create trigger on_dm_message after insert on public.dm_messages for each row execute function public.on_dm_message();

do $$ begin
  if to_regclass('public.group_members') is not null then
    execute $f$
      create or replace function public.notify_group_post() returns trigger
      language plpgsql security definer set search_path = public as $b$
      begin
        if new.group_id is not null then
          insert into public.notifications (user_id, actor, kind, post_id, group_id, text)
            select m.user_id, new.user_id, 'group_post', new.id, new.group_id, left(coalesce(new.caption, ''), 140)
            from public.group_members m where m.group_id = new.group_id and m.user_id <> new.user_id;
        end if;
        return new;
      end $b$;
      create or replace function public.notify_group_join() returns trigger
      language plpgsql security definer set search_path = public as $b$
      begin
        if new.role <> 'owner' then
          insert into public.notifications (user_id, actor, kind, group_id)
            select m.user_id, new.user_id, 'group_join', new.group_id
            from public.group_members m where m.group_id = new.group_id and m.role = 'owner' and m.user_id <> new.user_id;
        end if;
        return new;
      end $b$;
    $f$;
    execute 'drop trigger if exists on_group_post_notify on public.posts';
    execute 'create trigger on_group_post_notify after insert on public.posts for each row execute function public.notify_group_post()';
    execute 'drop trigger if exists on_group_join_notify on public.group_members';
    execute 'create trigger on_group_join_notify after insert on public.group_members for each row execute function public.notify_group_join()';
  end if;
end $$;

-- live updates for messages and notifications (each person only receives their own rows)
do $$ begin alter publication supabase_realtime add table public.dm_messages; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.dm_threads; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end $$;

------------------------------------------------------------------------------------------------
-- 4. KEEPING IT LIGHT
-- Old notifications go after 60 days (read ones after 30). The news function also clears
-- news older than 7 days and expired reports, sightings, outages, trail reports and pet posts
-- (with their photos). People's own posts, group posts and memories are never auto-deleted.
------------------------------------------------------------------------------------------------
create extension if not exists pg_cron;
do $$ begin perform cron.unschedule('smokies-tidy'); exception when others then null; end $$;
select cron.schedule('smokies-tidy', '17 4 * * *', $job$
  delete from public.notifications where created_at < now() - interval '60 days' or (read_at is not null and read_at < now() - interval '30 days');
$job$);

-- ================================================================ 06_tags.sql
-- Smokies Live update 6: tag people in group posts (the Polaroid wall).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Needs update 3 (groups) and update 5 (notifications) first; ALL_UPDATES.sql runs them in order.
--
-- How it works: a group post can name up to 20 people in `tagged`. The database keeps only
-- people who are really in that group (so a tag can never reach or reveal anything to an outsider),
-- and each tagged person gets one "tagged you" notification instead of the usual "posted in" one.

alter table public.posts add column if not exists tagged uuid[] not null default '{}';
alter table public.posts drop constraint if exists posts_tagged_check;
alter table public.posts add constraint posts_tagged_check check (cardinality(tagged) <= 20);

-- the feed view picks up the new column (it still reads through the privacy rules)
drop view if exists public.post_feed;
create view public.post_feed with (security_invoker = on) as
  select p.*, pr.handle, pr.name, pr.avatar_url,
    (select count(*) from public.likes l where l.post_id = p.id)::int as like_count,
    (select count(*) from public.comments c where c.post_id = p.id)::int as comment_count
  from public.posts p join public.profiles pr on pr.id = p.user_id;
grant select on public.post_feed to anon, authenticated;

-- keep only real fellow members: no strangers, no yourself, no repeats; public posts carry no tags
create or replace function public.clean_tags() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.group_id is null or new.tagged is null then
    new.tagged := '{}';
  else
    new.tagged := coalesce((select array_agg(distinct t) from unnest(new.tagged) t
      where t <> new.user_id and exists (select 1 from public.group_members m where m.group_id = new.group_id and m.user_id = t)), '{}');
  end if;
  return new;
end $$;
drop trigger if exists on_post_clean_tags on public.posts;
create trigger on_post_clean_tags before insert or update of tagged, group_id on public.posts for each row execute function public.clean_tags();

-- notifications learn a new kind: 'tag'
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like', 'comment', 'dm', 'group_post', 'group_join', 'tag'));

-- a new group post: tagged people hear "tagged you", everyone else in the group hears "posted in"
create or replace function public.notify_group_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.group_id is not null then
    insert into public.notifications (user_id, actor, kind, post_id, group_id, text)
      select m.user_id, new.user_id, case when m.user_id = any(new.tagged) then 'tag' else 'group_post' end,
        new.id, new.group_id, left(coalesce(new.caption, ''), 140)
      from public.group_members m where m.group_id = new.group_id and m.user_id <> new.user_id;
  end if;
  return new;
end $$;
drop trigger if exists on_group_post_notify on public.posts;
create trigger on_group_post_notify after insert on public.posts for each row execute function public.notify_group_post();

-- tags added later (editing a post) reach only the newly tagged people
create or replace function public.notify_new_tags() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.group_id is not null then
    insert into public.notifications (user_id, actor, kind, post_id, group_id, text)
      select t, new.user_id, 'tag', new.id, new.group_id, left(coalesce(new.caption, ''), 140)
      from unnest(new.tagged) t where not (t = any(coalesce(old.tagged, '{}')));
  end if;
  return new;
end $$;
drop trigger if exists on_post_tags_notify on public.posts;
create trigger on_post_tags_notify after update of tagged on public.posts for each row
  when (old.tagged is distinct from new.tagged) execute function public.notify_new_tags();

-- ================================================================ 07_locations.sql
-- Smokies Live update 7: family locations on the map.
-- Paste into Supabase > SQL Editor > New query, then Run. Safe to run again.
-- (ALL_UPDATES.sql includes this file and every earlier update in order.)
--
-- How privacy works:
-- * Nobody shares anything until they switch sharing on for one group. Off is the default.
-- * Sharing is per group: sharing with "Family" shows you to Family only, never to another group.
-- * Only members of that group can read your spot. The database enforces it (row level security),
--   so it holds no matter what app or tool asks.
-- * Turning sharing off deletes your row. Leaving a group, or being removed, deletes it too.
-- * Every share has an end time (1 hour, until tonight, or up to 7 days) and is hidden the moment it passes.
-- * Only your newest spot is kept: there is no history of where you have been.

create table if not exists public.member_locations (
  group_id uuid not null,
  user_id uuid not null default auth.uid(),
  lng double precision not null check (lng between -180 and 180),
  lat double precision not null check (lat between -90 and 90),
  accuracy real check (accuracy is null or accuracy >= 0),
  heading real check (heading is null or (heading >= 0 and heading < 360)),
  speed real check (speed is null or speed >= 0),
  until timestamptz not null default now() + interval '1 hour'
    check (until <= now() + interval '7 days 1 minute'),
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id),
  -- tied to the membership itself: leave or get removed and your spot goes with it
  foreign key (group_id, user_id) references public.group_members (group_id, user_id) on delete cascade
);
alter table public.member_locations enable row level security;

-- read: fellow members of that group, and only while the share is still running
drop policy if exists "members see shared spots" on public.member_locations;
create policy "members see shared spots" on public.member_locations for select to authenticated
  using (public.is_member(group_id) and until > now());

-- write: only your own row, only in a group you belong to
drop policy if exists "share my spot" on public.member_locations;
create policy "share my spot" on public.member_locations for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(group_id));
drop policy if exists "move my spot" on public.member_locations;
create policy "move my spot" on public.member_locations for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(group_id));
drop policy if exists "stop sharing" on public.member_locations;
create policy "stop sharing" on public.member_locations for delete to authenticated
  using (user_id = auth.uid());

-- the server stamps the time, so nobody can fake "just now"
create or replace function public.stamp_location() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists on_location_stamp on public.member_locations;
create trigger on_location_stamp before insert or update on public.member_locations
  for each row execute function public.stamp_location();

grant select, insert, update, delete on public.member_locations to authenticated;
revoke all on public.member_locations from anon;

-- "Stop sharing everywhere" in one tap
create or replace function public.stop_sharing_all() returns void
language sql security invoker set search_path = public as $$
  delete from public.member_locations where user_id = auth.uid();
$$;

-- expired shares are already invisible; this clears them out of the table every 15 minutes
select cron.schedule('smokies-locations', '*/15 * * * *', $job$ delete from public.member_locations where until < now() $job$);

-- ================================================================ 08_web_push.sql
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

-- ================================================================ 10_friends.sql
-- Smokies Live update 10: friends.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Needs update 5 (messages + notifications) and update 6 (tags) first.
--
-- How it works: you ask someone to be friends, they say yes, and from then on you can see each
-- other's "Friends only" posts. Profiles (name, username, photo, bio) and "Everyone" posts stay
-- public as before; family group posts stay members-only. Nobody can see who else your friends are.

create table if not exists public.friendships (
  a uuid not null references public.profiles on delete cascade,        -- the smaller id of the two
  b uuid not null references public.profiles on delete cascade,
  asked_by uuid not null references public.profiles on delete cascade, -- who sent the request
  status text not null default 'asked' check (status in ('asked', 'friends')),
  created_at timestamptz not null default now(),
  since timestamptz,
  primary key (a, b),
  check (a < b), check (asked_by in (a, b))
);
create index if not exists friendships_b_idx on public.friendships (b);

alter table public.friendships enable row level security;
drop policy if exists "your friendships" on public.friendships;
create policy "your friendships" on public.friendships for select using (auth.uid() in (a, b));
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;  -- changes only through the functions below

create or replace function public.are_friends(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select x is not null and y is not null and exists (select 1 from public.friendships
    where a = least(x, y) and b = greatest(x, y) and status = 'friends');
$$;

-- notifications learn two new kinds
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('like', 'comment', 'dm', 'group_post', 'group_join', 'tag', 'friend_request', 'friend_accept'));

-- ask someone to be friends; if they already asked you, this says yes instead
create or replace function public.add_friend(other uuid) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); f public.friendships;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if other is null or other = me then raise exception 'Pick someone else'; end if;
  if not exists (select 1 from public.profiles where id = other) then raise exception 'That person is not here'; end if;
  if public.blocked_between(me, other) then raise exception 'You can''t add this person'; end if;
  select * into f from public.friendships where a = least(me, other) and b = greatest(me, other);
  if f.status = 'friends' then return 'friends'; end if;
  if f.asked_by = other then  -- they asked first: say yes
    update public.friendships set status = 'friends', since = now() where a = f.a and b = f.b;
    delete from public.notifications where user_id = me and actor = other and kind = 'friend_request';
    insert into public.notifications (user_id, actor, kind) values (other, me, 'friend_accept');
    return 'friends';
  end if;
  if f.asked_by = me then return 'asked'; end if;
  if (select count(*) from public.friendships where asked_by = me and created_at > now() - interval '1 day') >= 50 then
    raise exception 'That is a lot of friend requests for one day. Try again tomorrow.';
  end if;
  insert into public.friendships (a, b, asked_by) values (least(me, other), greatest(me, other), me);
  insert into public.notifications (user_id, actor, kind) values (other, me, 'friend_request');
  return 'asked';
end $$;

-- cancel a request, say no to one, or stop being friends (quietly: nobody is told)
create or replace function public.remove_friend(other uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  delete from public.friendships where a = least(me, other) and b = greatest(me, other);
  delete from public.notifications where kind in ('friend_request', 'friend_accept')
    and ((user_id = me and actor = other) or (user_id = other and actor = me));
end $$;

-- how many friends someone has (the number only, never the list)
create or replace function public.friend_count(who uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.friendships where status = 'friends' and who in (a, b);
$$;

-- blocking someone also ends the friendship
create or replace function public.unfriend_on_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.friendships where a = least(new.blocker, new.blocked) and b = greatest(new.blocker, new.blocked);
  return new;
end $$;
drop trigger if exists on_block_unfriend on public.blocks;
create trigger on_block_unfriend after insert on public.blocks for each row execute function public.unfriend_on_block();

grant execute on function public.add_friend(uuid) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.friend_count(uuid) to anon, authenticated;
grant execute on function public.are_friends(uuid, uuid) to anon, authenticated;

-- posts can be "Friends only": you and your friends see them, nobody else (and never on the public map)
alter table public.posts add column if not exists friends_only boolean not null default false;
alter table public.posts drop constraint if exists posts_friends_only_check;
alter table public.posts add constraint posts_friends_only_check check (not (friends_only and group_id is not null));

drop policy if exists "posts readable" on public.posts;
create policy "posts readable" on public.posts for select using (
  case when group_id is not null then public.is_member(group_id)
       else auth.uid() = user_id or (not hidden and (not friends_only or public.are_friends(auth.uid(), user_id))) end);

-- the feed view picks up the new column (it still reads through the privacy rules)
drop view if exists public.post_feed;
create view public.post_feed with (security_invoker = on) as
  select p.*, pr.handle, pr.name, pr.avatar_url,
    (select count(*) from public.likes l where l.post_id = p.id)::int as like_count,
    (select count(*) from public.comments c where c.post_id = p.id)::int as comment_count
  from public.posts p join public.profiles pr on pr.id = p.user_id;
grant select on public.post_feed to anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.friendships; exception when duplicate_object then null; end $$;


-- Smokies Live update 16: photos and videos in messages, and group chats.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Needs updates 3 (groups) and 5 (messages) first. Nothing here deletes anyone's messages.
--
-- How privacy works: chat photos and videos live in their own private storage bucket,
-- in a folder per conversation (dm/<conversation>/… or g/<group>/…). Only the people in that
-- conversation or group can open or add files there; the database checks it on every request.
-- Like Snapchat, photos and videos disappear by default: a 👻 snap is deleted for good once
-- everyone it was sent to has opened it, or after 7 days. Anyone in the chat can tap "Save in
-- chat" while it's open, and then it stays like any other message.

------------------------------------------------------------------------------------------------
-- 1. PHOTOS AND VIDEOS IN ONE-TO-ONE MESSAGES
------------------------------------------------------------------------------------------------
alter table public.dm_messages add column if not exists media_path text;    -- dm/<thread>/<file>
alter table public.dm_messages add column if not exists media_kind text;    -- 'photo' or 'video'
alter table public.dm_messages add column if not exists media_meta jsonb;   -- {w, h, dur, poster}
alter table public.dm_messages add column if not exists once boolean not null default false;
alter table public.dm_messages add column if not exists seen_by uuid[] not null default '{}';
alter table public.dm_messages add column if not exists gone boolean not null default false;
alter table public.dm_messages add column if not exists saved_by uuid references public.profiles on delete set null;
-- a photo can come without words now
alter table public.dm_messages drop constraint if exists dm_messages_body_check;
alter table public.dm_messages add constraint dm_messages_body_check
  check (char_length(body) <= 2000 and (char_length(body) >= 1 or media_path is not null or gone));
alter table public.dm_messages drop constraint if exists dm_messages_media_check;
alter table public.dm_messages add constraint dm_messages_media_check check (
  (media_path is null or (media_path like 'dm/' || thread_id::text || '/%' and media_path not like '%..%'))
  and (media_kind is null or media_kind in ('photo', 'video')));

------------------------------------------------------------------------------------------------
-- 2. GROUP CHATS
-- Every private group (family, friends, neighbors) gets a chat next to its photo wall.
------------------------------------------------------------------------------------------------
create table if not exists public.group_messages (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups on delete cascade,
  sender uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null default '',
  media_path text,
  media_kind text,
  media_meta jsonb,
  once boolean not null default false,
  seen_by uuid[] not null default '{}',
  gone boolean not null default false,
  saved_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  constraint group_messages_body_check check (char_length(body) <= 2000 and (char_length(body) >= 1 or media_path is not null or gone)),
  constraint group_messages_media_check check (
    (media_path is null or (media_path like 'g/' || group_id::text || '/%' and media_path not like '%..%'))
    and (media_kind is null or media_kind in ('photo', 'video')))
);
create index if not exists group_messages_group_idx on public.group_messages (group_id, created_at desc);

-- the chat list shows each group's latest line and whether you've read it
alter table public.groups add column if not exists last_at timestamptz;
alter table public.groups add column if not exists last_text text;
alter table public.groups add column if not exists last_from uuid;
alter table public.group_members add column if not exists chat_read timestamptz not null default now();

alter table public.group_messages enable row level security;
drop policy if exists "members read the chat" on public.group_messages;
create policy "members read the chat" on public.group_messages for select using (public.is_member(group_id));
drop policy if exists "members write in the chat" on public.group_messages;
create policy "members write in the chat" on public.group_messages for insert to authenticated
  with check (sender = auth.uid() and public.is_member(group_id) and not gone and seen_by = '{}' and saved_by is null);
drop policy if exists "unsend your own group message" on public.group_messages;
create policy "unsend your own group message" on public.group_messages for delete using (sender = auth.uid());
revoke all on public.group_messages from anon;
grant select, insert, delete on public.group_messages to authenticated;

-- nobody can sneak a pre-opened or already-gone snap into a one-to-one chat either
drop policy if exists "send as yourself" on public.dm_messages;
create policy "send as yourself" on public.dm_messages for insert to authenticated with check (
  sender = auth.uid() and public.in_dm(thread_id) and not gone and seen_by = '{}' and saved_by is null
  and not exists (select 1 from public.dm_threads t where t.id = thread_id and public.blocked_between(t.a, t.b)));

-- the group owner can add people straight to a group (used when you start a group chat)
create or replace function public.add_group_people(gid uuid, people uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); added int := 0; p uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not public.is_owner(gid) then raise exception 'Only the group owner can add people'; end if;
  if coalesce(array_length(people, 1), 0) > 50 then raise exception 'Add up to 50 people at a time'; end if;
  if (select count(*) from public.group_members where group_id = gid) + coalesce(array_length(people, 1), 0) > 200 then raise exception 'That group is full'; end if;
  foreach p in array coalesce(people, '{}') loop
    if p <> me and exists (select 1 from public.profiles where id = p) and not public.blocked_between(me, p) then
      insert into public.group_members (group_id, user_id) values (gid, p) on conflict do nothing;
      if found then added := added + 1; end if;
    end if;
  end loop;
  return added;
end $$;
revoke all on function public.add_group_people(uuid, uuid[]) from public, anon;
grant execute on function public.add_group_people(uuid, uuid[]) to authenticated;

-- mark a group chat read up to now
create or replace function public.read_group_chat(gid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.group_members set chat_read = now() where group_id = gid and user_id = auth.uid();
  update public.notifications set read_at = now() where user_id = auth.uid() and kind = 'group_msg' and group_id = gid and read_at is null;
end $$;
revoke all on function public.read_group_chat(uuid) from public, anon;
grant execute on function public.read_group_chat(uuid) to authenticated;

------------------------------------------------------------------------------------------------
-- 3. NOTIFICATIONS: chat lines say "Photo" or "Video" when there are no words
-- New kind 'group_msg'. Added to whatever kinds already exist, so other updates keep theirs.
------------------------------------------------------------------------------------------------
do $$
declare def text; kinds text[];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'public.notifications'::regclass;
  select coalesce(array_agg(distinct m[1]), '{}') into kinds from regexp_matches(coalesce(def, ''), '''([a-z_]+)''', 'g') as m;
  kinds := array(select distinct unnest(kinds || array['like', 'comment', 'dm', 'group_post', 'group_join', 'tag', 'friend_request', 'friend_accept', 'group_msg']));
  execute 'alter table public.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

create or replace function public.chat_line(body text, kind text, once boolean) returns text
language sql immutable as $$
  select case when coalesce(body, '') <> '' and not coalesce(once, false) then left(body, 140)
              when once then case when kind = 'video' then '👻 Video' else '👻 Photo' end
              when kind = 'video' then '🎥 Video' else '📷 Photo' end;
$$;

create or replace function public.on_dm_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.dm_threads; other uuid; nid bigint; recent int; line text := public.chat_line(new.body, new.media_kind, new.once);
begin
  select count(*) into recent from public.dm_messages where sender = new.sender and created_at > now() - interval '1 minute';
  if recent > 30 then raise exception 'Slow down a little'; end if;
  update public.dm_threads set last_at = new.created_at, last_text = left(line, 120), last_from = new.sender,
    a_read = case when a = new.sender then new.created_at else a_read end,
    b_read = case when b = new.sender then new.created_at else b_read end
    where id = new.thread_id returning * into t;
  other := case when t.a = new.sender then t.b else t.a end;
  -- one unread line per conversation, so a burst of messages doesn't buzz the phone ten times
  select id into nid from public.notifications where user_id = other and kind = 'dm' and thread_id = new.thread_id and read_at is null limit 1;
  if nid is not null then
    update public.notifications set n = n + 1, text = line, created_at = now() where id = nid;
  else
    insert into public.notifications (user_id, actor, kind, thread_id, text) values (other, new.sender, 'dm', new.thread_id, line);
  end if;
  return new;
end $$;

create or replace function public.on_group_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare recent int; line text := public.chat_line(new.body, new.media_kind, new.once);
begin
  select count(*) into recent from public.group_messages where sender = new.sender and created_at > now() - interval '1 minute';
  if recent > 30 then raise exception 'Slow down a little'; end if;
  update public.groups set last_at = new.created_at, last_text = left(line, 120), last_from = new.sender where id = new.group_id;
  update public.group_members set chat_read = new.created_at where group_id = new.group_id and user_id = new.sender;
  begin -- a notification is a bonus: it must never stop the message itself
    -- one unread line per group per person: a busy family chat buzzes once until you look
    update public.notifications x set n = x.n + 1, actor = new.sender, text = line, created_at = now()
      where x.kind = 'group_msg' and x.group_id = new.group_id and x.read_at is null and x.user_id <> new.sender;
    insert into public.notifications (user_id, actor, kind, group_id, text)
      select m.user_id, new.sender, 'group_msg', new.group_id, line from public.group_members m
      where m.group_id = new.group_id and m.user_id <> new.sender
        and not exists (select 1 from public.notifications x where x.user_id = m.user_id and x.kind = 'group_msg' and x.group_id = new.group_id and x.read_at is null);
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists on_group_message on public.group_messages;
create trigger on_group_message after insert on public.group_messages for each row execute function public.on_group_message();

------------------------------------------------------------------------------------------------
-- 4. 👻 VIEW ONCE
-- saw_snap() is called when someone opens a view-once photo or video. Once everyone it was sent
-- to has seen it, the message is marked gone and the phone that opened it last deletes the file
-- (the storage rule below lets it). The words stay out of it: a snap never shows its caption
-- in the chat list or a notification.
------------------------------------------------------------------------------------------------
create or replace function public.snap_files(m_path text, m_meta jsonb) returns text[]
language sql immutable as $$
  select array_remove(array[m_path, nullif(m_meta ->> 'poster', '')], null);
$$;

create or replace function public.saw_snap(chat text, mid bigint) returns text[]
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d public.dm_messages; g public.group_messages; need int; have int;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if chat = 'dm' then
    select * into d from public.dm_messages where id = mid;
    if d.id is null or not public.in_dm(d.thread_id) then raise exception 'Not your conversation'; end if;
    if not d.once or d.sender = me then return '{}'; end if;
    update public.dm_messages set seen_by = array(select distinct unnest(seen_by || me)), gone = true where id = mid;
    return public.snap_files(d.media_path, d.media_meta);
  elsif chat = 'group' then
    select * into g from public.group_messages where id = mid;
    if g.id is null or not public.is_member(g.group_id) then raise exception 'Not your group'; end if;
    if not g.once or g.sender = me then return '{}'; end if;
    update public.group_messages set seen_by = array(select distinct unnest(seen_by || me)) where id = mid returning * into g;
    select count(*) into need from public.group_members where group_id = g.group_id and user_id <> g.sender;
    select count(*) into have from public.group_members where group_id = g.group_id and user_id <> g.sender and user_id = any (g.seen_by);
    if have >= need then
      update public.group_messages set gone = true where id = mid;
      return public.snap_files(g.media_path, g.media_meta);
    end if;
    return '{}';
  end if;
  raise exception 'Unknown chat';
end $$;

-- "Save in chat": anyone in the chat can keep a snap while its file is still there
create or replace function public.save_snap(chat text, mid bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if chat = 'dm' then
    update public.dm_messages set once = false, gone = false, saved_by = auth.uid()
      where id = mid and once and media_path is not null and public.in_dm(thread_id);
  else
    update public.group_messages set once = false, gone = false, saved_by = auth.uid()
      where id = mid and once and media_path is not null and public.is_member(group_id);
  end if;
  return found;
end $$;

-- after the file is deleted, forget where it was (the bubble then just says "Opened")
create or replace function public.snap_cleared(chat text, mid bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if chat = 'dm' then
    update public.dm_messages set media_path = null, media_meta = media_meta - 'poster' where id = mid and gone and once and public.in_dm(thread_id);
  else
    update public.group_messages set media_path = null, media_meta = media_meta - 'poster' where id = mid and gone and once and public.is_member(group_id);
  end if;
end $$;

-- may this chat file be deleted by a member? (only once its view-once message is gone)
create or replace function public.chat_file_gone(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.dm_messages where gone and once and path = any (public.snap_files(media_path, media_meta)) and public.in_dm(thread_id))
      or exists (select 1 from public.group_messages where gone and once and path = any (public.snap_files(media_path, media_meta)) and public.is_member(group_id));
$$;

-- who may open files in a chat folder: dm/<thread>/… → the two people; g/<group>/… → members
create or replace function public.can_chat_file(path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare f text[] := storage.foldername(path); cid uuid;
begin
  if array_length(f, 1) < 2 or path like '%..%' then return false; end if;
  begin cid := f[2]::uuid; exception when others then return false; end;
  if f[1] = 'dm' then return public.in_dm(cid) and not exists (select 1 from public.dm_threads t where t.id = cid and public.blocked_between(t.a, t.b)); end if;
  if f[1] = 'g' then return public.is_member(cid); end if;
  return false;
end $$;

revoke all on function public.saw_snap(text, bigint) from public, anon;
revoke all on function public.snap_cleared(text, bigint) from public, anon;
revoke all on function public.save_snap(text, bigint) from public, anon;
grant execute on function public.save_snap(text, bigint) to authenticated;
grant execute on function public.saw_snap(text, bigint) to authenticated;
grant execute on function public.snap_cleared(text, bigint) to authenticated;
grant execute on function public.chat_file_gone(text) to authenticated;
grant execute on function public.can_chat_file(text) to authenticated;

------------------------------------------------------------------------------------------------
-- 5. THE PRIVATE BUCKET FOR CHAT PHOTOS AND VIDEOS
-- Photos are shrunk on the phone (1080 px) and videos kept under 60 seconds, 25 MB at most.
------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = 26214400,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];

drop policy if exists "chat files for the people in the chat" on storage.objects;
create policy "chat files for the people in the chat" on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and public.can_chat_file(name));
drop policy if exists "add chat files to your chats" on storage.objects;
create policy "add chat files to your chats" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and public.can_chat_file(name));
drop policy if exists "remove your chat files or opened snaps" on storage.objects;
create policy "remove your chat files or opened snaps" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-media' and (owner = auth.uid() or public.chat_file_gone(name)));

------------------------------------------------------------------------------------------------
-- 6. LIVE UPDATES AND TIDYING
------------------------------------------------------------------------------------------------
do $$ begin alter publication supabase_realtime add table public.group_messages; exception when duplicate_object then null; end $$;

-- view-once snaps nobody opened in 7 days are marked gone; the next phone to open that chat
-- deletes the file. Ordinary photos and messages are never deleted automatically.
do $$ begin perform cron.unschedule('smokies-snaps'); exception when others then null; end $$;
select cron.schedule('smokies-snaps', '41 4 * * *', $job$
  update public.dm_messages set gone = true where once and not gone and created_at < now() - interval '7 days';
  update public.group_messages set gone = true where once and not gone and created_at < now() - interval '7 days';
$job$);
