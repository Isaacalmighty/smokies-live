-- Smokies Live update 47, part 1 of 3: public groups (hiking, fishing, yard sales...).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then parts 2 and 3.
-- Safe to run again. Run it after update 30 (safety locks).
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- How it works:
--  * Family groups stay exactly as they are: private, invite only, only members see anything.
--    Every group that exists today stays private, and a private group can never be switched to public.
--  * A public group can be found and read by anyone. Only members post, comment and like,
--    and joining is one tap. Public groups have no group chat (strangers' chat is where trouble starts).
--  * New public groups (and renamed ones) wait for a moderator's OK before anyone else sees them.
--  * If a group owner removes someone from a public group, that person can't just join again.
--  * Posting in a public group doesn't ping every member (that would be hundreds of notifications).

alter table public.groups add column if not exists visibility text not null default 'private';
alter table public.groups add column if not exists status text not null default 'live';
alter table public.groups add column if not exists topic text;
alter table public.groups add column if not exists about text;
alter table public.groups add column if not exists town text;
alter table public.groups add column if not exists note text;   -- a moderator's reason, shown to the owner
alter table public.groups drop constraint if exists groups_visibility_check;
alter table public.groups add constraint groups_visibility_check check (visibility in ('private', 'public'));
alter table public.groups drop constraint if exists groups_status_check;
alter table public.groups add constraint groups_status_check check (status in ('live', 'pending', 'hidden'));
alter table public.groups drop constraint if exists groups_topic_check;
alter table public.groups add constraint groups_topic_check check (topic is null or topic in
  ('outdoors', 'fishing', 'hunting', 'swap', 'pets', 'faith', 'food', 'photos', 'history', 'sports', 'help', 'family', 'other'));
alter table public.groups drop constraint if exists groups_about_check;
alter table public.groups add constraint groups_about_check check (char_length(about) <= 400 and char_length(town) <= 40);
create index if not exists groups_public_idx on public.groups (visibility, status) where visibility = 'public';

-- people a group owner removed from a public group
create table if not exists public.group_bans (
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.group_bans enable row level security;
revoke all on public.group_bans from anon, authenticated;

-- is this a public group anyone can see right now? (owner rights, so policies can use it)
create or replace function public.group_is_public(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.groups where id = gid and visibility = 'public' and status = 'live');
$$;
grant execute on function public.group_is_public(uuid) to anon, authenticated;
create or replace function public.group_is_open(gid uuid) returns boolean   -- public in any state (live, waiting, hidden)
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.groups where id = gid and visibility = 'public');
$$;
grant execute on function public.group_is_open(uuid) to anon, authenticated;

-- owners can change the name, emoji, color and description, but never public/private or the review state.
-- A public group that gets a new name goes back for a moderator's OK.
create or replace function public.group_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_moderator() then return new; end if;
  if tg_op = 'INSERT' then
    new.visibility := 'private'; new.status := 'live'; new.note := null;  -- public groups are made with create_public_group()
  else
    new.visibility := old.visibility; new.status := old.status; new.note := old.note;
    if old.visibility = 'public' and lower(btrim(new.name)) is distinct from lower(btrim(old.name)) and old.status = 'live' then
      new.status := 'pending';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_group_guard on public.groups;
create trigger ab_group_guard before insert or update on public.groups for each row execute function public.group_guard();

-- nobody joins a group they were removed from, or a public group a moderator took down
create or replace function public.group_join_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'owner' then return new; end if;
  if exists (select 1 from public.group_bans where group_id = new.group_id and user_id = new.user_id) then
    raise exception 'You can''t join that group';
  end if;
  if exists (select 1 from public.groups where id = new.group_id and visibility = 'public' and status = 'hidden') then
    raise exception 'That group isn''t available';
  end if;
  return new;
end $$;
drop trigger if exists ab_group_join_guard on public.group_members;
create trigger ab_group_join_guard before insert on public.group_members for each row execute function public.group_join_guard();

-- an owner removing someone from a public group keeps them out
create or replace function public.group_remove_ban() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() <> old.user_id and public.group_is_open(old.group_id) then
    insert into public.group_bans (group_id, user_id) values (old.group_id, old.user_id) on conflict do nothing;
  end if;
  return old;
end $$;
drop trigger if exists on_group_remove_ban on public.group_members;
create trigger on_group_remove_ban after delete on public.group_members for each row execute function public.group_remove_ban();

select 'Part 1 done. Now run part 2.' as next_step;
