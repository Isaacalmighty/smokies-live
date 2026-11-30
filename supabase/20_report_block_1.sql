-- Smokies Live update 20, part 1 of 4: report and block.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then do parts 2, 3 and 4 the same way, in order.
-- Safe to run again. If Supabase shows "Potential issues detected", press "Run without RLS" (every table here already has its security on).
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
