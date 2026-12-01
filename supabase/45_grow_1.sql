-- Smokies Live update 45, part 1 of 2: "Invite a friend" links and badges.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then do part 2 the same way.
-- Safe to run again. If Supabase shows "Potential issues detected", press "Run without RLS".
-- Needs update 10 (friends) first.
--
-- Everyone gets one personal invite link (smokieslive.tech/?invite=K7Q2MX). When someone new joins
-- from it, the two of you become friends right away, the inviter hears "Sam joined from your invite",
-- and the inviter's count goes up toward badges (1, 3, 10, 25 friends brought in).
-- Rules so it can't be gamed:
--  * only a brand-new account (made in the last 14 days) can be counted, and only once, ever
--  * nobody can invite themselves, and blocked people can't be linked
--  * at most 30 counted joins per inviter per day (throwaway-account farming stops there)
--  * the tables can only be changed through the functions below
--  * a link shows only the inviter's first name and photo: never their posts, groups or friends

create table if not exists public.invite_codes (
  user_id uuid primary key references public.profiles on delete cascade,
  code text not null unique check (code ~ '^[2-9A-HJKMNP-Z]{6}$'),
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
drop policy if exists "your invite code" on public.invite_codes;
create policy "your invite code" on public.invite_codes for select using (user_id = auth.uid());
revoke all on public.invite_codes from anon, authenticated;
grant select on public.invite_codes to authenticated;

create table if not exists public.invites (
  invitee uuid primary key references public.profiles on delete cascade,  -- each person is counted once, ever
  inviter uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  check (invitee <> inviter)
);
create index if not exists invites_inviter_idx on public.invites (inviter, created_at desc);
alter table public.invites enable row level security;
drop policy if exists "your invites" on public.invites;
create policy "your invites" on public.invites for select using (auth.uid() in (inviter, invitee));
revoke all on public.invites from anon, authenticated;
grant select on public.invites to authenticated;

-- your own link's code (made the first time you ask)
create or replace function public.my_invite_code() returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c text; abc constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; tries int := 0;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.profiles where id = me) then raise exception 'Set up your profile first'; end if;
  select code into c from public.invite_codes where user_id = me;
  if c is not null then return c; end if;
  loop
    c := (select string_agg(substr(abc, 1 + floor(random() * length(abc))::int, 1), '') from generate_series(1, 6));
    begin
      insert into public.invite_codes (user_id, code) values (me, c);
      return c;
    exception when unique_violation then
      select code into c from public.invite_codes where user_id = me;  -- made at the same moment in another tab
      if c is not null then return c; end if;
      tries := tries + 1; if tries > 8 then raise exception 'Try again'; end if;
    end;
  end loop;
end $$;
revoke all on function public.my_invite_code() from public, anon;
grant execute on function public.my_invite_code() to authenticated;

-- a stand-in until update 20 (report and block) is in, so this file runs on its own too
do $$ begin
  if to_regprocedure('public.is_banned(uuid)') is not null then
    execute $f$create or replace function public.is_banned_quiet(who uuid) returns boolean language sql stable security definer set search_path = public as 'select public.is_banned(who)'$f$;
  else
    execute $f$create or replace function public.is_banned_quiet(who uuid) returns boolean language sql stable as 'select false'$f$;
  end if;
end $$;
revoke all on function public.is_banned_quiet(uuid) from public, anon, authenticated;
-- who sent this link? (first name and photo only, for the "Sam invited you" welcome)
create or replace function public.invite_lookup(c text) returns table (first_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select split_part(btrim(coalesce(nullif(p.name, ''), p.handle)), ' ', 1)::text, p.avatar_url
  from public.invite_codes i join public.profiles p on p.id = i.user_id
  where i.code = upper(btrim(c)) and char_length(c) between 4 and 12
    and not public.is_banned_quiet(p.id)
$$;
revoke all on function public.invite_lookup(text) from public;
grant execute on function public.invite_lookup(text) to anon, authenticated;

-- the new person, once signed in, says who invited them: 'joined', 'already', 'too_old', 'self', or 'no_code'
create or replace function public.claim_invite(c text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); who uuid; born timestamptz;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from public.invites where invitee = me) then return 'already'; end if;
  select user_id into who from public.invite_codes where code = upper(btrim(coalesce(c, '')));
  if who is null then return 'no_code'; end if;
  if who = me then return 'self'; end if;
  select created_at into born from auth.users where id = me;
  if born is null or born < now() - interval '14 days' then return 'too_old'; end if;
  if not exists (select 1 from public.profiles where id = me) then return 'no_code'; end if;
  if public.blocked_between(me, who) or public.is_banned_quiet(who) then return 'no_code'; end if;
  if (select count(*) from public.invites where inviter = who and created_at > now() - interval '1 day') >= 30 then return 'busy'; end if;
  insert into public.invites (invitee, inviter) values (me, who) on conflict do nothing;
  if not found then return 'already'; end if;
  -- friends right away (both sides wanted it: one sent the link, the other opened it and joined)
  insert into public.friendships (a, b, asked_by, status, since) values (least(me, who), greatest(me, who), who, 'friends', now())
    on conflict (a, b) do update set status = 'friends', since = coalesce(public.friendships.since, now());
  begin
    insert into public.notifications (user_id, actor, kind, text) values (who, me, 'friend_accept', 'invite');
  exception when others then null;  -- a notification rule saying no never stops the join
  end;
  return 'joined';
end $$;
revoke all on function public.claim_invite(text) from public, anon;
grant execute on function public.claim_invite(text) to authenticated;

-- how many people someone has brought in (just the number: anyone can see it, it's what badges show)
create or replace function public.invite_count(who uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.invites where inviter = who
$$;
revoke all on function public.invite_count(uuid) from public;
grant execute on function public.invite_count(uuid) to anon, authenticated;

-- END OF 45_grow_1
