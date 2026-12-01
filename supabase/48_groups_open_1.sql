-- Smokies Live update 48, part 1 of 2: anyone can start a public group.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then part 2.
-- Safe to run again. Run it after update 47 (public groups).
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- What changes:
--  * A new public group is public right away. No waiting for a moderator.
--  * To keep spam out: the account has to be at least a day old, 3 public groups per person,
--    no copying another group's name, and a group that 3 different people report hides itself
--    until a moderator looks (Approve brings it back).
--  * Renaming a group no longer hides it.
--  * Family groups don't change: private, invite only.

create or replace function public.create_public_group(gname text, gemoji text, gcolor text, gtopic text, gabout text, gtown text)
returns public.groups
language plpgsql security definer set search_path = public as $$
declare g public.groups; mod boolean := public.is_moderator();
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if public.is_banned(auth.uid()) then raise exception 'Your account can''t do that'; end if;
  if char_length(btrim(coalesce(gname, ''))) < 3 then raise exception 'Give the group a name'; end if;
  if not mod and (select created_at from auth.users where id = auth.uid()) > now() - interval '1 day' then
    raise exception 'New accounts can start a public group after their first day. You can join groups now.';
  end if;
  if not mod and (select count(*) from public.groups where created_by = auth.uid() and visibility = 'public') >= 3 then
    raise exception 'You can start up to 3 public groups';
  end if;
  if exists (select 1 from public.groups where visibility = 'public' and status <> 'hidden'
             and lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(gname, '[^a-zA-Z0-9]', '', 'g'))) then
    raise exception 'There''s already a public group with that name';
  end if;
  insert into public.groups (name, emoji, color, created_by, visibility, status, topic, about, town)
  values (btrim(gname), coalesce(nullif(gemoji, ''), '🏕️'), coalesce(gcolor, '#3f8f4f'), auth.uid(), 'public', 'live',
          gtopic, nullif(btrim(gabout), ''), nullif(btrim(gtown), ''))
  returning * into g;
  return g;
end $$;
revoke all on function public.create_public_group(text, text, text, text, text, text) from public, anon;
grant execute on function public.create_public_group(text, text, text, text, text, text) to authenticated;

-- owners still can't flip public/private or undo a take-down; a new name just stays live now
create or replace function public.group_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_moderator() then return new; end if;
  if tg_op = 'INSERT' then
    new.visibility := 'private'; new.status := 'live'; new.note := null;
  else
    new.visibility := old.visibility; new.status := old.status; new.note := old.note;
  end if;
  return new;
end $$;

-- groups waiting from before this update go public now
update public.groups set status = 'live', note = null where visibility = 'public' and status = 'pending';

-- the 8 starter groups go away (with anything posted in them)
do $$
declare owner uuid := (select user_id from public.moderators order by created_at limit 1); n int; p int;
begin
  select count(*), coalesce(sum((select count(*) from public.posts x where x.group_id = g.id)), 0) into n, p
  from public.groups g where g.visibility = 'public' and g.created_by = owner and g.name in
    ('Hiking the Smokies', 'Fishing the creeks and lakes', 'Yard sales and swaps', 'Smokies photography',
     'Neighbors helping neighbors', 'Local eats', 'Church and community', 'Sevier County history');
  delete from public.groups g where g.visibility = 'public' and g.created_by = owner and g.name in
    ('Hiking the Smokies', 'Fishing the creeks and lakes', 'Yard sales and swaps', 'Smokies photography',
     'Neighbors helping neighbors', 'Local eats', 'Church and community', 'Sevier County history');
  raise notice 'Removed % starter groups and % posts in them', n, p;
end $$;

select 'Part 1 done. Now run part 2.' as next_step;
