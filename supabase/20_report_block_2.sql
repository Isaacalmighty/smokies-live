-- Smokies Live update 20, part 2 of 4: report and block (blocking).
-- Run parts 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".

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
