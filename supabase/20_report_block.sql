-- Smokies Live update 20: report and block.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Needs update 5 (messages + blocks) first. Best run after the other new updates (friends, group chat):
-- it adds its block rule to the group chat only if that table already exists. Running it again later is fine.
--
-- How it works:
--  * Block: the two people stop seeing each other everywhere (profiles, posts, comments, likes,
--    messages, notifications, family locations), and neither can message the other. The person
--    who was blocked is never told. The database enforces this, not just the app.
--  * Report: anyone signed in can report a post, a comment, a message or an account. A copy of
--    what was reported is kept with the report, so it can still be reviewed if it is deleted.
--    When 3 different people report the same post or comment, it is hidden until reviewed.
--  * Moderators (just Isaac for now) see the reports in the app and can remove the content,
--    ban the account, or say it looks fine. Nobody can make themselves a moderator from the app.
--
-- These rules are added as extra "and also" checks (restrictive policies), so they stack on top
-- of the group and friends rules without replacing them.

------------------------------------------------------------------------------------------------
-- 1. MODERATORS AND BANS (only changed from the Supabase dashboard / SQL editor, never the app)
------------------------------------------------------------------------------------------------
create table if not exists public.moderators (
  user_id uuid primary key references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.bans (
  user_id uuid primary key references public.profiles on delete cascade,
  reason text,
  created_at timestamptz not null default now()
);
alter table public.moderators enable row level security;
alter table public.bans enable row level security;
revoke all on public.moderators, public.bans from anon, authenticated;

create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.moderators where user_id = auth.uid());
$$;
create or replace function public.is_banned(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select who is not null and exists (select 1 from public.bans where user_id = who);
$$;
-- can the person asking see things made by "who"? yes for yourself; no if either blocked the
-- other; no if "who" is banned (moderators still see banned accounts, to review them)
create or replace function public.can_see_user(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select who is null or who = auth.uid() or (
    not exists (select 1 from public.blocks where (blocker = auth.uid() and blocked = who) or (blocker = who and blocked = auth.uid()))
    and (not exists (select 1 from public.bans where user_id = who) or exists (select 1 from public.moderators where user_id = auth.uid())));
$$;
grant execute on function public.is_moderator() to anon, authenticated;
grant execute on function public.is_banned(uuid) to anon, authenticated;
grant execute on function public.can_see_user(uuid) to anon, authenticated;
grant execute on function public.blocked_between(uuid, uuid) to anon, authenticated;

------------------------------------------------------------------------------------------------
-- 2. BLOCKS: hide both people from each other everywhere
------------------------------------------------------------------------------------------------
alter table public.comments add column if not exists hidden boolean not null default false;

drop policy if exists "safety: profiles" on public.profiles;
create policy "safety: profiles" on public.profiles as restrictive for select using (public.can_see_user(id));

drop policy if exists "safety: posts" on public.posts;
create policy "safety: posts" on public.posts as restrictive for select using (
  auth.uid() = user_id or (public.can_see_user(user_id) and not hidden));
drop policy if exists "safety: banned can't post" on public.posts;
create policy "safety: banned can't post" on public.posts as restrictive for insert with check (not public.is_banned(auth.uid()));

drop policy if exists "safety: comments" on public.comments;
create policy "safety: comments" on public.comments as restrictive for select using (
  auth.uid() = user_id or (public.can_see_user(user_id) and not hidden));
drop policy if exists "safety: banned can't comment" on public.comments;
create policy "safety: banned can't comment" on public.comments as restrictive for insert with check (not public.is_banned(auth.uid()) and hidden = false);

drop policy if exists "safety: likes" on public.likes;
create policy "safety: likes" on public.likes as restrictive for select using (public.can_see_user(user_id));
drop policy if exists "safety: banned can't like" on public.likes;
create policy "safety: banned can't like" on public.likes as restrictive for insert with check (not public.is_banned(auth.uid()));

drop policy if exists "safety: conversations" on public.dm_threads;
create policy "safety: conversations" on public.dm_threads as restrictive for select using (not public.blocked_between(a, b));
drop policy if exists "safety: messages" on public.dm_messages;
create policy "safety: messages" on public.dm_messages as restrictive for select using (public.can_see_user(sender));
-- (the hidden conversation can't be looked up from the app any more, so check for a block with owner rights)
create or replace function public.dm_blocked(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.dm_threads t where t.id = tid and public.blocked_between(t.a, t.b));
$$;
grant execute on function public.dm_blocked(uuid) to authenticated;
drop policy if exists "safety: banned can't message" on public.dm_messages;
drop policy if exists "safety: no messages after a block" on public.dm_messages;
create policy "safety: no messages after a block" on public.dm_messages as restrictive for insert with check (
  not public.is_banned(auth.uid()) and not public.dm_blocked(thread_id));

drop policy if exists "safety: notifications" on public.notifications;
create policy "safety: notifications" on public.notifications as restrictive for select using (public.can_see_user(actor));

do $$ begin
  if to_regclass('public.member_locations') is not null then
    execute 'drop policy if exists "safety: locations" on public.member_locations';
    execute 'create policy "safety: locations" on public.member_locations as restrictive for select using (public.can_see_user(user_id))';
  end if;
  if to_regclass('public.group_messages') is not null then  -- family group chat
    execute 'drop policy if exists "safety: group chat" on public.group_messages';
    execute 'create policy "safety: group chat" on public.group_messages as restrictive for select using (public.can_see_user(sender))';
    execute 'drop policy if exists "safety: banned can''t chat" on public.group_messages';
    execute 'create policy "safety: banned can''t chat" on public.group_messages as restrictive for insert with check (not public.is_banned(auth.uid()))';
  end if;
  if to_regclass('public.report_votes') is not null then
    execute 'drop policy if exists "safety: votes" on public.report_votes';
    execute 'create policy "safety: votes" on public.report_votes as restrictive for select using (public.can_see_user(user_id))';
  end if;
end $$;

-- a block clears the notifications between the two people (update 10 also ends a friendship)
create or replace function public.on_block_cleanup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.notifications where (user_id = new.blocker and actor = new.blocked) or (user_id = new.blocked and actor = new.blocker);
  return new;
end $$;
drop trigger if exists on_block_cleanup on public.blocks;
create trigger on_block_cleanup after insert on public.blocks for each row execute function public.on_block_cleanup();

-- the people you blocked (their profiles are hidden from you everywhere else, so this is how you find them to unblock)
create or replace function public.my_blocks() returns table (id uuid, handle text, name text, avatar_url text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.handle, p.name, p.avatar_url, b.created_at from public.blocks b join public.profiles p on p.id = b.blocked
  where b.blocker = auth.uid() order by b.created_at desc;
$$;
revoke all on function public.my_blocks() from public, anon;
grant execute on function public.my_blocks() to authenticated;

------------------------------------------------------------------------------------------------
-- 3. REPORTS
------------------------------------------------------------------------------------------------
alter table public.reports add column if not exists kind text not null default 'post';
alter table public.reports add column if not exists comment_id uuid;
alter table public.reports add column if not exists message_id bigint;
alter table public.reports add column if not exists target_user uuid references public.profiles on delete cascade;
alter table public.reports add column if not exists snapshot jsonb;
alter table public.reports add column if not exists status text not null default 'open';
alter table public.reports add column if not exists handled_at timestamptz;
alter table public.reports add column if not exists target_id text;   -- the reported thing's id, kept even if it is deleted
alter table public.reports add column if not exists action text;      -- what the moderator did
update public.reports set target_id = post_id::text where target_id is null and post_id is not null;
alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('post', 'comment', 'message', 'user'));
alter table public.reports drop constraint if exists reports_status_check;
alter table public.reports add constraint reports_status_check check (status in ('open', 'removed', 'dismissed'));
-- keep the report (and its copy of what was said) even if the post, comment or message is deleted
alter table public.reports drop constraint if exists reports_post_id_fkey;
alter table public.reports add constraint reports_post_id_fkey foreign key (post_id) references public.posts on delete set null;
alter table public.reports drop constraint if exists reports_comment_id_fkey;
alter table public.reports add constraint reports_comment_id_fkey foreign key (comment_id) references public.comments on delete set null;
alter table public.reports drop constraint if exists reports_message_id_fkey;
alter table public.reports add constraint reports_message_id_fkey foreign key (message_id) references public.dm_messages on delete set null;
create index if not exists reports_open_idx on public.reports (status, created_at desc);
create index if not exists reports_target_idx on public.reports (kind, target_id);

-- you can only report something you can actually see
drop policy if exists "report as yourself" on public.reports;
create policy "report as yourself" on public.reports for insert to authenticated with check (
  auth.uid() = user_id and status = 'open' and not public.is_banned(auth.uid()) and case kind
    when 'post' then post_id is not null and exists (select 1 from public.posts p where p.id = post_id)
    when 'comment' then comment_id is not null and exists (select 1 from public.comments c where c.id = comment_id)
    when 'message' then message_id is not null and exists (select 1 from public.dm_messages m where m.id = message_id)
    when 'user' then target_user is not null and target_user <> auth.uid()
    else false end);
drop policy if exists "see your reports" on public.reports;
create policy "see your reports" on public.reports for select using (auth.uid() = user_id);
revoke all on public.reports from anon;
grant select, insert on public.reports to authenticated;

-- fill in who is being reported and keep a copy of what was there; skip repeats
create or replace function public.fill_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid; snap jsonb;
begin
  new.status := 'open'; new.handled_at := null; new.action := null;
  if new.kind = 'post' then
    select user_id, jsonb_build_object('caption', caption, 'image_url', image_url, 'video_url', video_url, 'place', place_name, 'tag', tag, 'in_group', group_id is not null, 'at', created_at)
      into who, snap from public.posts where id = new.post_id;
    new.comment_id := null; new.message_id := null;
  elsif new.kind = 'comment' then
    select user_id, jsonb_build_object('body', body, 'on_post', post_id, 'at', created_at) into who, snap from public.comments where id = new.comment_id;
    new.post_id := null; new.message_id := null;
  elsif new.kind = 'message' then
    select m.sender, jsonb_build_object('body', m.body, 'at', m.created_at)
        || jsonb_strip_nulls(jsonb_build_object('media_path', to_jsonb(m)->>'media_path', 'media_kind', to_jsonb(m)->>'media_kind'))
      into who, snap from public.dm_messages m where m.id = new.message_id;
    new.post_id := null; new.comment_id := null;
  else
    who := new.target_user; snap := '{}'::jsonb; new.post_id := null; new.comment_id := null; new.message_id := null;
  end if;
  if who is null or who = new.user_id then return null; end if;  -- gone, or reporting yourself: nothing to do
  new.target_user := who;
  new.target_id := coalesce(new.post_id::text, new.comment_id::text, new.message_id::text, who::text);
  new.snapshot := coalesce(snap, '{}'::jsonb) || (select jsonb_build_object('handle', handle, 'name', name, 'avatar_url', avatar_url, 'bio', bio) from public.profiles where id = who);
  new.reason := left(coalesce(nullif(trim(new.reason), ''), 'No reason given'), 300);
  if exists (select 1 from public.reports r where r.user_id = new.user_id and r.status = 'open' and r.kind = new.kind and r.target_id = new.target_id) then
    return null;  -- already reported by you and waiting for review
  end if;
  if (select count(*) from public.reports where user_id = new.user_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'That is a lot of reports for one day. Thank you, we will look at the ones you sent.';
  end if;
  return new;
end $$;
drop trigger if exists fill_report on public.reports;
create trigger fill_report before insert on public.reports for each row execute function public.fill_report();

-- 3 different people reporting the same post or comment hides it until a moderator looks
create or replace function public.auto_hide_reported() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'post' and (select count(distinct user_id) from public.reports where kind = 'post' and post_id = new.post_id and status = 'open') >= 3 then
    update public.posts set hidden = true where id = new.post_id;
  elsif new.kind = 'comment' and (select count(distinct user_id) from public.reports where kind = 'comment' and comment_id = new.comment_id and status = 'open') >= 3 then
    update public.comments set hidden = true where id = new.comment_id;
  end if;
  return new;
end $$;
drop trigger if exists auto_hide_reported on public.reports;
create trigger auto_hide_reported after insert on public.reports for each row execute function public.auto_hide_reported();

------------------------------------------------------------------------------------------------
-- 4. THE MODERATOR'S TOOLS (each one checks that you are a moderator)
------------------------------------------------------------------------------------------------
-- am I a moderator, and how many things are waiting?
create or replace function public.mod_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_moderator() then jsonb_build_object('mod', false)
    else jsonb_build_object('mod', true, 'open', (select count(distinct (kind, target_id)) from public.reports where status = 'open')) end;
$$;

-- reports, one card per reported thing, newest first
create or replace function public.mod_reports(which text default 'open') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.is_moderator() then raise exception 'Only moderators can see reports'; end if;
  with r as (
    select *, kind || ':' || target_id as k from public.reports
    where case when which = 'open' then status = 'open' else status <> 'open' and handled_at > now() - interval '30 days' end
  ), g as (
    select k, min(kind) as kind, min(target_id) as id,
      count(distinct user_id) as people, max(created_at) as last_at, max(status) as status,
      (array_agg(snapshot order by created_at desc))[1] as snapshot,
      (array_agg(target_user order by created_at desc))[1] as target_user,
      jsonb_agg(distinct reason) as reasons
    from r group by k
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', g.k, 'kind', g.kind, 'id', g.id, 'people', g.people, 'last_at', g.last_at, 'status', g.status,
      'snapshot', g.snapshot, 'reasons', g.reasons, 'user', g.target_user,
      'banned', public.is_banned(g.target_user),
      'user_reports', (select count(distinct x.id) from public.reports x where x.target_user = g.target_user),
      'gone', case g.kind when 'post' then not exists (select 1 from public.posts where id::text = g.id)
                          when 'comment' then not exists (select 1 from public.comments where id::text = g.id)
                          when 'message' then not exists (select 1 from public.dm_messages where id::text = g.id)
                          else not exists (select 1 from public.profiles where id::text = g.id) end,
      'hidden', case g.kind when 'post' then coalesce((select hidden from public.posts where id::text = g.id), false)
                            when 'comment' then coalesce((select hidden from public.comments where id::text = g.id), false)
                            else false end
    ) order by g.last_at desc), '[]'::jsonb) into out from g;
  return out;
end $$;

-- act on a reported thing: 'remove' it, 'ban' the person (hides everything they made), 'dismiss'
-- (looks fine: shows it again if it was auto-hidden), or 'restore' (undo a remove or ban)
create or replace function public.mod_act(p_kind text, p_id text, p_action text) returns text
language plpgsql security definer set search_path = public as $$
declare who uuid; was_ban boolean;
begin
  if not public.is_moderator() then raise exception 'Only moderators can do that'; end if;
  if p_kind not in ('post', 'comment', 'message', 'user') or p_action not in ('remove', 'ban', 'dismiss', 'restore') then raise exception 'Unknown action'; end if;
  select target_user into who from public.reports where kind = p_kind and target_id = p_id order by created_at desc limit 1;
  if who is null then raise exception 'Nothing was reported there'; end if;
  was_ban := exists (select 1 from public.reports where kind = p_kind and target_id = p_id and action = 'ban');

  -- record the decision first (deleting a message clears its link in the report)
  update public.reports set status = case when p_action in ('dismiss', 'restore') then 'dismissed' else 'removed' end,
    action = p_action, handled_at = now() where kind = p_kind and target_id = p_id;

  if p_action = 'remove' then
    if p_kind = 'post' then update public.posts set hidden = true where id::text = p_id;
    elsif p_kind = 'comment' then update public.comments set hidden = true where id::text = p_id;
    elsif p_kind = 'message' then delete from public.dm_messages where id::text = p_id;
    else insert into public.bans (user_id, reason) values (who, 'account removed by moderator') on conflict do nothing; end if;
  elsif p_action = 'ban' then
    insert into public.bans (user_id, reason) values (who, 'banned by moderator') on conflict do nothing;
    if p_kind = 'post' then update public.posts set hidden = true where id::text = p_id; end if;
    if p_kind = 'comment' then update public.comments set hidden = true where id::text = p_id; end if;
    if p_kind = 'message' then delete from public.dm_messages where id::text = p_id; end if;
    -- everything else reported about this person is handled too
    update public.reports set status = 'removed', action = 'ban', handled_at = now() where target_user = who and status = 'open';
  else -- dismiss (looks fine) or restore (undo): show it again, and lift a ban made from this card
    if p_kind = 'post' then update public.posts set hidden = false where id::text = p_id; end if;
    if p_kind = 'comment' then update public.comments set hidden = false where id::text = p_id; end if;
    if p_action = 'restore' and (p_kind = 'user' or was_ban) then delete from public.bans where user_id = who; end if;
  end if;
  return 'ok';
end $$;

revoke all on function public.mod_status() from public, anon;
revoke all on function public.mod_reports(text) from public, anon;
revoke all on function public.mod_act(text, text, text) from public, anon;
grant execute on function public.mod_status() to authenticated;
grant execute on function public.mod_reports(text) to authenticated;
grant execute on function public.mod_act(text, text, text) to authenticated;

-- moderators can open the private family photo or video that was reported (and nothing else)
drop policy if exists "moderators see reported group photos" on storage.objects;
create policy "moderators see reported group photos" on storage.objects for select to authenticated using (
  bucket_id = 'group-photos' and public.is_moderator() and exists (select 1 from public.reports r
    where r.snapshot->>'image_url' = 'gp:' || name or r.snapshot->>'video_url' = 'gp:' || name));

-- and the reported photo or video in a private message (chat photos, update 17 chat snaps)
drop policy if exists "moderators see reported chat photos" on storage.objects;
create policy "moderators see reported chat photos" on storage.objects for select to authenticated using (
  bucket_id = 'chat-media' and public.is_moderator() and exists (select 1 from public.reports r where r.snapshot->>'media_path' = name));
