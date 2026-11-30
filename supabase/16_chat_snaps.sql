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
