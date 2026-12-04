-- Smokies Live update 61: safety check of 12/4 (upload and spam limits).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Run it after every earlier update. The last line says END OF 61.
--
-- What it fixes:
--  1. Photo and video space. The free plan has 1 GB for every file in the app. Until now one
--     account could upload as many files as it liked, so a single troublemaker (or a robot that
--     signs up) could fill the whole 1 GB in a few minutes, and then nobody could post photos.
--     Now each account can add at most 150 files and 300 MB a day; brand-new accounts (first
--     2 days) at most 40 files and 100 MB. Normal family posting never comes close.
--     Moderators have no limit.
--  2. Groups. The app's "make a group" button already stopped at 20 groups per person, but the
--     database itself still let someone add groups directly. Now the database stops at 20 too.
--  3. Check-ins: at most 40 a day per person. Reports: at most 60 a day per person.

-- 1. daily upload allowance (counts files still stored that this account added in the last 24 hours)
create or replace function public.upload_room() returns boolean
language plpgsql stable security definer set search_path = public, storage as $$
declare me uuid := auth.uid(); n int; bytes bigint; fresh boolean;
begin
  if me is null then return true; end if;  -- signed-out uploads are refused by the other rules anyway
  if public.is_moderator() then return true; end if;
  select count(*), coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end), 0)
    into n, bytes
    from storage.objects o
   where o.created_at > now() - interval '24 hours'
     and coalesce(to_jsonb(o)->>'owner_id', to_jsonb(o)->>'owner') = me::text;
  fresh := coalesce((select created_at from auth.users where id = me) > now() - interval '2 days', true);
  if fresh then return n < 40 and bytes < 100 * 1048576; end if;
  return n < 150 and bytes < 300 * 1048576;
end $$;
revoke all on function public.upload_room() from public, anon;
grant execute on function public.upload_room() to authenticated;
drop policy if exists "daily upload allowance" on storage.objects;
create policy "daily upload allowance" on storage.objects as restrictive for insert to authenticated
  with check (public.upload_room());

-- 2. at most 20 groups per person, however they are made
create or replace function public.group_count_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') and coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then return new; end if;
  if public.is_moderator() then return new; end if;
  if (select count(*) from public.groups where created_by = new.created_by) >= 20 then
    raise exception 'You have made the most groups allowed';
  end if;
  return new;
end $$;
revoke all on function public.group_count_guard() from public, anon, authenticated;
drop trigger if exists ac_group_count_guard on public.groups;
create trigger ac_group_count_guard before insert on public.groups for each row execute function public.group_count_guard();

-- 3. check-ins and reports per day
create or replace function public.daily_row_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; cap int := tg_argv[0]::int;
begin
  if coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then return new; end if;
  if public.is_moderator() then return new; end if;
  execute format('select count(*) from public.%I where user_id = $1 and created_at > now() - interval ''24 hours''', tg_table_name)
    into n using new.user_id;
  if n >= cap then raise exception 'That is a lot for one day. Try again tomorrow.'; end if;
  return new;
end $$;
revoke all on function public.daily_row_limit() from public, anon, authenticated;
drop trigger if exists ad_checkin_daily on public.checkins;
create trigger ad_checkin_daily before insert on public.checkins for each row execute function public.daily_row_limit('40');
drop trigger if exists ad_report_daily on public.reports;
create trigger ad_report_daily before insert on public.reports for each row execute function public.daily_row_limit('60');

-- END OF 61
