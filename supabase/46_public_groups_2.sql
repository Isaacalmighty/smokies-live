-- Smokies Live update 46, part 2 of 3: public groups (who can see and do what).
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".

-- anyone can find a public group once a moderator has OK'd it
drop policy if exists "public groups are listed" on public.groups;
create policy "public groups are listed" on public.groups for select using (visibility = 'public' and status = 'live');

-- anyone can read posts in a live public group. This adds to the family-group rule, it doesn't
-- replace it, and the block and take-down rules still apply on top.
drop policy if exists "public group posts readable" on public.posts;
create policy "public group posts readable" on public.posts for select
  using (group_id is not null and not hidden and public.group_is_public(group_id));

-- but only members comment and like in a public group
drop policy if exists "groups: members comment" on public.comments;
create policy "groups: members comment" on public.comments as restrictive for insert to authenticated with check (
  not exists (select 1 from public.posts p where p.id = post_id and p.group_id is not null and not public.is_member(p.group_id)));
drop policy if exists "groups: members like" on public.likes;
create policy "groups: members like" on public.likes as restrictive for insert to authenticated with check (
  not exists (select 1 from public.posts p where p.id = post_id and p.group_id is not null and not public.is_member(p.group_id)));

-- nothing new goes into a group a moderator took down
drop policy if exists "groups: not taken down" on public.posts;
create policy "groups: not taken down" on public.posts as restrictive for insert to authenticated with check (
  group_id is null or not exists (select 1 from public.groups g where g.id = group_id and g.status = 'hidden'));

-- no group chat in public groups
do $$ begin
  if to_regclass('public.group_messages') is not null then
    execute 'drop policy if exists "groups: no chat in public groups" on public.group_messages';
    execute 'create policy "groups: no chat in public groups" on public.group_messages as restrictive for insert to authenticated with check (not public.group_is_open(group_id))';
  end if;
end $$;

-- posting in a public group doesn't ping every member, and joins don't ping the owner
create or replace function public.public_group_quiet() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('group_post', 'group_join') and new.group_id is not null and public.group_is_open(new.group_id) then return null; end if;
  return new;
end $$;
drop trigger if exists a0_public_group_quiet on public.notifications;
create trigger a0_public_group_quiet before insert on public.notifications for each row execute function public.public_group_quiet();

-- the list of public groups, with how many people and how busy (and, for you, whether you're in)
create or replace function public.public_groups() returns table (
  id uuid, name text, emoji text, color text, about text, topic text, town text, status text, note text,
  created_by uuid, owner_name text, members int, posts_week int, last_post timestamptz, joined boolean, invite_code text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.emoji, g.color, g.about, g.topic, g.town, g.status,
    case when g.created_by = auth.uid() or public.is_moderator() then g.note end,
    g.created_by, coalesce(pr.name, pr.handle),
    (select count(*) from public.group_members m where m.group_id = g.id)::int,
    (select count(*) from public.posts p where p.group_id = g.id and not p.hidden and p.created_at > now() - interval '7 days')::int,
    (select max(p.created_at) from public.posts p where p.group_id = g.id and not p.hidden),
    public.is_member(g.id),
    case when public.is_member(g.id) then g.invite_code end
  from public.groups g left join public.profiles pr on pr.id = g.created_by
  where g.visibility = 'public' and (g.status = 'live' or g.created_by = auth.uid() or public.is_moderator())
  order by g.status <> 'pending', g.name;
$$;
revoke all on function public.public_groups() from public;
grant execute on function public.public_groups() to anon, authenticated;

-- start a public group: up to 3 each, names can't copy another public group, waits for a moderator's OK
create or replace function public.create_public_group(gname text, gemoji text, gcolor text, gtopic text, gabout text, gtown text)
returns public.groups
language plpgsql security definer set search_path = public as $$
declare g public.groups; mod boolean := public.is_moderator();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if public.is_banned(auth.uid()) then raise exception 'Your account can''t do that'; end if;
  if not mod and (select count(*) from public.groups where created_by = auth.uid() and visibility = 'public') >= 3 then
    raise exception 'You can start up to 3 public groups';
  end if;
  if exists (select 1 from public.groups where visibility = 'public' and status <> 'hidden'
             and lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(coalesce(gname, ''), '[^a-zA-Z0-9]', '', 'g'))) then
    raise exception 'There''s already a public group with that name';
  end if;
  insert into public.groups (name, emoji, color, created_by, visibility, status, topic, about, town)
  values (btrim(gname), coalesce(nullif(gemoji, ''), '🏕️'), coalesce(gcolor, '#3f8f4f'), auth.uid(), 'public',
          case when mod then 'live' else 'pending' end, gtopic, nullif(btrim(gabout), ''), nullif(btrim(gtown), ''))
  returning * into g;
  return g;
end $$;
revoke all on function public.create_public_group(text, text, text, text, text, text) from public, anon;
grant execute on function public.create_public_group(text, text, text, text, text, text) to authenticated;

-- join a live public group with one tap (30 joins a day at most)
create or replace function public.join_public_group(gid uuid) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from public.groups where id = gid and visibility = 'public' and status = 'live';
  if g.id is null then raise exception 'That group isn''t available'; end if;
  if (select count(*) from public.group_members where user_id = auth.uid() and role <> 'owner' and joined_at > now() - interval '1 day') >= 30 then
    raise exception 'That''s a lot of groups for one day. Try again tomorrow.';
  end if;
  if (select count(*) from public.group_members where group_id = gid) >= 5000 then raise exception 'That group is full'; end if;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid()) on conflict do nothing;
  return g;
end $$;
revoke all on function public.join_public_group(uuid) from public, anon;
grant execute on function public.join_public_group(uuid) to authenticated;

-- moderators: approve, turn down or take down a public group
create or replace function public.review_group(gid uuid, new_status text, why text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Only moderators can do that'; end if;
  if new_status not in ('live', 'pending', 'hidden') then raise exception 'Unknown status'; end if;
  update public.groups set status = new_status, note = case when new_status = 'live' then null else left(why, 200) end
  where id = gid and visibility = 'public';
end $$;
revoke all on function public.review_group(uuid, text, text) from public, anon;
grant execute on function public.review_group(uuid, text, text) to authenticated;

select 'Part 2 done. Now run part 3.' as next_step;
