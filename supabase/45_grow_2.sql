-- Smokies Live update 45, part 2 of 2: business QR code scan counts and "Founding member" numbers.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run (after part 1).
-- Safe to run again. If Supabase shows "Potential issues detected", press "Run without RLS".
-- Needs update 12 (business pages) first.
--
-- * Every business page gets a printable QR code (for the counter, menu or cabin fridge). Each scan
--   adds one to that day's count, and the owner sees "Scanned 41 times this week" on their page.
--   Only the owner and the admin can see the counts. Counts can only go up by one at a time, only for
--   approved pages, and at most 5,000 a day, so nobody can fake a huge number.
-- * The first 500 people to join get a "Founding member #N" badge on their profile.

create table if not exists public.biz_scans (
  business_id uuid not null references public.businesses on delete cascade,
  day date not null,
  n int not null default 0 check (n between 0 and 5000),
  primary key (business_id, day)
);
alter table public.biz_scans enable row level security;
drop policy if exists "owner sees scans" on public.biz_scans;
create policy "owner sees scans" on public.biz_scans for select
  using (public.is_admin() or exists (select 1 from public.businesses b where b.id = business_id and b.owner = auth.uid()));
revoke all on public.biz_scans from anon, authenticated;
grant select on public.biz_scans to authenticated;

-- one scan of a page's QR code (the app calls this once per phone per day)
create or replace function public.biz_scan(bid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/New_York')::date;
begin
  if not exists (select 1 from public.businesses where id = bid and status = 'live') then return; end if;
  insert into public.biz_scans (business_id, day, n) values (bid, d, 1)
    on conflict (business_id, day) do update set n = least(public.biz_scans.n + 1, 5000);
end $$;
revoke all on function public.biz_scan(uuid) from public;
grant execute on function public.biz_scan(uuid) to anon, authenticated;

-- the owner's numbers: today, the last 7 days, the last 30 days, and all time
create or replace function public.biz_scan_stats(bid uuid) returns table (today int, week int, month int, total int)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(n) filter (where day = (now() at time zone 'America/New_York')::date), 0)::int,
         coalesce(sum(n) filter (where day > (now() at time zone 'America/New_York')::date - 7), 0)::int,
         coalesce(sum(n) filter (where day > (now() at time zone 'America/New_York')::date - 30), 0)::int,
         coalesce(sum(n), 0)::int
  from public.biz_scans
  where business_id = bid
    and (public.is_admin() or exists (select 1 from public.businesses b where b.id = bid and b.owner = auth.uid()))
$$;
revoke all on function public.biz_scan_stats(uuid) from public, anon;
grant execute on function public.biz_scan_stats(uuid) to authenticated;

-- someone's place in line: 1 for the first account ever made, and so on (null after 500)
create or replace function public.member_number(who uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when x.n <= 500 then x.n end from (
    select (select count(*) from public.profiles q where (q.created_at, q.id) <= (p.created_at, p.id))::int as n
    from public.profiles p where p.id = who
  ) x
$$;
revoke all on function public.member_number(uuid) from public;
grant execute on function public.member_number(uuid) to anon, authenticated;

-- END OF 45_grow_2
