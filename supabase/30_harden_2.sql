-- Smokies Live update 30, part 2 of 3: privacy locks.
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- What it fixes:
--  * Anyone on the internet could list every file in the public photos folder, including photos
--    from "Friends only" posts and photos people deleted from their posts. Now each person can
--    list only their own folder. Photos on public posts still show for everyone, as before.
--  * Anyone could ask "are these two people friends?" or "did this person block that person?"
--    about any two accounts. Now you can only ask about yourself.
--  * Family group invite codes could be guessed by trying codes over and over. Now there is a limit
--    on wrong tries, and new codes are longer (old invite links keep working).
--  * Usernames and names that pretend to be Smokies Live or a moderator are refused.

------------------------------------------------------------------------------------------------
-- 1. PHOTOS FOLDER: you can list only your own files
------------------------------------------------------------------------------------------------
drop policy if exists "photos readable" on storage.objects;
drop policy if exists "list your own photos" on storage.objects;
create policy "list your own photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

------------------------------------------------------------------------------------------------
-- 2. FRIENDS AND BLOCKS: only answer questions about yourself
-- (the database's own rules and jobs still get full answers; people in the app only about themselves)
------------------------------------------------------------------------------------------------
create or replace function public.asking_about_self(x uuid, y uuid) returns boolean
language sql stable as $$
  select coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated')
      or (auth.uid() is not null and auth.uid() in (x, y));
$$;

create or replace function public.blocked_between(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.asking_about_self(x, y)
     and exists (select 1 from public.blocks where (blocker = x and blocked = y) or (blocker = y and blocked = x));
$$;

do $$ begin
  if to_regclass('public.friendships') is not null then
    execute $f$
      create or replace function public.are_friends(x uuid, y uuid) returns boolean
      language sql stable security definer set search_path = public as $b$
        select x is not null and y is not null and public.asking_about_self(x, y) and exists (select 1 from public.friendships
          where a = least(x, y) and b = greatest(x, y) and status = 'friends');
      $b$;
    $f$;
  end if;
end $$;

------------------------------------------------------------------------------------------------
-- 3. GROUP INVITE CODES: 10 wrong tries an hour, and longer new codes
------------------------------------------------------------------------------------------------
create table if not exists public.join_tries (
  user_id uuid not null,
  at timestamptz not null default now()
);
create index if not exists join_tries_user_idx on public.join_tries (user_id, at desc);
alter table public.join_tries enable row level security;
revoke all on public.join_tries from anon, authenticated;

-- a wrong code answers with nothing (instead of an error) so the wrong try can be counted
create or replace function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select count(*) from public.join_tries where user_id = auth.uid() and at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many tries. Wait an hour, then try again.';
  end if;
  select * into g from public.groups where invite_code = upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
  if g.id is null then
    insert into public.join_tries (user_id) values (auth.uid());
    return null;
  end if;
  if (select count(*) from public.group_members where group_id = g.id) >= 200 then raise exception 'That group is full'; end if;
  insert into public.group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;
revoke all on function public.join_group(text) from public, anon;
grant execute on function public.join_group(text) to authenticated;

alter table public.groups alter column invite_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
create or replace function public.new_invite_code(gid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  if not public.is_owner(gid) then raise exception 'Only the group owner can do that'; end if;
  update public.groups set invite_code = c where id = gid;
  return c;
end $$;
revoke all on function public.new_invite_code(uuid) from public, anon;
grant execute on function public.new_invite_code(uuid) to authenticated;

-- clear old tries once a day
do $$ begin perform cron.unschedule('smokies-join-tries'); exception when others then null; end $$;
do $$ begin
  perform cron.schedule('smokies-join-tries', '29 4 * * *', $c$delete from public.join_tries where at < now() - interval '1 day'$c$);
exception when others then null; end $$;

------------------------------------------------------------------------------------------------
-- 4. NO PRETENDING TO BE SMOKIES LIVE OR A MODERATOR
------------------------------------------------------------------------------------------------
create or replace function public.name_guard() returns trigger
language plpgsql set search_path = public as $$
declare h text := lower(coalesce(new.handle, '')); n text := lower(regexp_replace(coalesce(new.name, ''), '[^A-Za-z]', '', 'g'));
begin
  if current_user not in ('anon', 'authenticated') or public.is_moderator() then return new; end if;
  if new.handle is distinct from old.handle and (
       h ~ '^(admin|administrator|moderator|mod|mods|official|support|help|staff|team|security|root|system|nps|nws|tdot|police|sheriff|ems|911)$'
       or replace(replace(h, '.', ''), '_', '') ~ '(smokieslive|smokylive|moderator)') then
    raise exception 'That username is taken. Try another one.';
  end if;
  if new.name is distinct from old.name and n ~ '(smokieslive|smokylive|moderator)' then
    raise exception 'Please pick a different name.';
  end if;
  return new;
end $$;
drop trigger if exists ac_name_guard on public.profiles;
create trigger ac_name_guard before update on public.profiles for each row execute function public.name_guard();

select 'Part 2 of 3 is done' as done;
