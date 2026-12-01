-- Smokies Live update 32, part 1 of 2: the For You feed (what you've been into).
-- Run after update 22 (reposts and hashtags) and update 30 (safety locks).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- This part adds one small table the app writes two things into:
--  * "watched": you watched a video for a while (a hint you like that kind of thing)
--  * "less":    you tapped "Show me less like this" on a post
-- Only you can see or change your own rows. Nobody else, not even other signed-in people,
-- can read what you watched or hid. At most 300 a day, so a broken phone can't flood it.

do $$ begin
  if to_regprocedure('public.find_hashtags(text,text)') is null or to_regprocedure('public.stamp_created()') is null then
    raise exception 'Run update 22 (reposts, all 3 parts) and update 30 (safety locks, all 3 parts) first, then this.';
  end if;
end $$;

create table if not exists public.feed_signals (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  kind text not null check (kind in ('watched', 'less')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id, kind)
);
create index if not exists feed_signals_recent on public.feed_signals (user_id, created_at desc);

alter table public.feed_signals enable row level security;
revoke all on public.feed_signals from anon, authenticated;
grant select, insert, delete on public.feed_signals to authenticated;
grant select on public.feed_signals to anon;  -- so the feed works signed out (the rule below still shows them nothing)

drop policy if exists "your own signals" on public.feed_signals;
create policy "your own signals" on public.feed_signals for select using (auth.uid() = user_id);
drop policy if exists "add your own signals" on public.feed_signals;
create policy "add your own signals" on public.feed_signals for insert with check (
  auth.uid() = user_id and exists (select 1 from public.posts p where p.id = post_id));  -- only posts you can see
drop policy if exists "remove your own signals" on public.feed_signals;
create policy "remove your own signals" on public.feed_signals for delete using (auth.uid() = user_id);

-- the server sets the time, and keeps the daily limit
create or replace function public.feed_signal_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from public.feed_signals where user_id = new.user_id and created_at > now() - interval '1 day') >= 300 then
    return null;  -- quietly skip: it's only a hint, no need to show an error
  end if;
  return new;
end $$;
drop trigger if exists feed_signal_guard on public.feed_signals;
create trigger feed_signal_guard before insert on public.feed_signals for each row execute function public.feed_signal_guard();

-- old hints fade out: keep 90 days (runs with the nightly clean-up if pg_cron is on)
do $$ begin
  perform cron.schedule('smokies-feed-signals-cleanup', '17 8 * * *', $c$delete from public.feed_signals where created_at < now() - interval '90 days'$c$);
exception when others then null; end $$;

select 'Part 1 of 2 done. Now run part 2.' as result;
