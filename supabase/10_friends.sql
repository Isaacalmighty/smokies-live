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
