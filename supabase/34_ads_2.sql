-- Smokies Live update 34, part 2 of 3: approving ads, stopping them, and counting views and taps.
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.

-- the admin's buttons: approve (the clock starts now), turn down with a reason, or end early
create or replace function public.review_ad(aid uuid, decision text, why text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only a moderator can do that'; end if;
  if decision = 'live' then
    update public.ads set status = 'live', note = null,
      starts_at = coalesce(starts_at, now()),
      ends_at = coalesce(ends_at, now() + make_interval(days => public.ad_plan_days(plan)))
    where id = aid;
  elsif decision in ('rejected', 'ended') then
    update public.ads set status = decision, note = left(why, 200),
      ends_at = case when decision = 'ended' then least(coalesce(ends_at, now()), now()) else ends_at end
    where id = aid;
  else raise exception 'Unknown choice'; end if;
end $$;

-- the admin marks an ad paid (or free, for founding sponsors). A card payment can fill pay_ref later.
create or replace function public.mark_ad_paid(aid uuid, yes boolean, ref text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only a moderator can do that'; end if;
  update public.ads set paid = yes, pay_ref = left(ref, 200) where id = aid;
end $$;

-- the owner (or admin) stops a running ad early
create or replace function public.stop_ad(aid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ads set status = 'ended', ends_at = least(coalesce(ends_at, now()), now())
  where id = aid and status in ('live', 'pending') and (owner = auth.uid() or public.is_admin());
  if not found then raise exception 'Could not stop that ad'; end if;
end $$;

revoke all on function public.review_ad(uuid, text, text) from public, anon;
revoke all on function public.mark_ad_paid(uuid, boolean, text) from public, anon;
revoke all on function public.stop_ad(uuid) from public, anon;
grant execute on function public.review_ad(uuid, text, text) to authenticated;
grant execute on function public.mark_ad_paid(uuid, boolean, text) to authenticated;
grant execute on function public.stop_ad(uuid) to authenticated;

------------------------------------------------------------------------------------------------
-- views and taps: once per person (or phone) per ad per day. Nobody can read this table;
-- owners only get totals from ad_results().
------------------------------------------------------------------------------------------------
create table if not exists public.ad_marks (
  ad_id uuid not null references public.ads on delete cascade,
  day date not null default ((now() at time zone 'America/New_York')::date),
  who text not null,
  kind text not null check (kind in ('view', 'tap')),
  primary key (ad_id, day, kind, who)
);
alter table public.ad_marks enable row level security;
revoke all on public.ad_marks from anon, authenticated;

-- the app calls this when an ad has been on screen for a second (view) or its button was tapped (tap)
create or replace function public.ad_seen(ids uuid[], what text, device text default null) returns void
language plpgsql security definer set search_path = public as $$
declare w text; today date := (now() at time zone 'America/New_York')::date;
begin
  if what not in ('view', 'tap') then return; end if;
  if auth.uid() is not null then w := auth.uid()::text;
  elsif device ~ '^[A-Za-z0-9-]{8,40}$' then w := 'd:' || device;
  else return; end if;
  -- one phone can't pump the numbers: at most 300 marks a day
  if (select count(*) from public.ad_marks m where m.who = w and m.day = today) >= 300 then return; end if;
  insert into public.ad_marks (ad_id, day, who, kind)
  select a.id, today, w, what from public.ads a
  where a.id = any (ids[1:10]) and a.status = 'live' and now() between a.starts_at and a.ends_at
    and a.owner is distinct from auth.uid()            -- your own looks don't count
  on conflict do nothing;
  -- tidy up now and then: marks older than 120 days
  if random() < 0.01 then delete from public.ad_marks where day < today - 120; end if;
end $$;
revoke all on function public.ad_seen(uuid[], text, text) from public;
grant execute on function public.ad_seen(uuid[], text, text) to anon, authenticated;

-- results for the owner (or admin): totals and a line per day. Never who.
create or replace function public.ad_results(aid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not exists (select 1 from public.ads where id = aid and (owner = auth.uid() or public.is_admin())) then
    raise exception 'Not your ad';
  end if;
  select jsonb_build_object(
    'views', count(*) filter (where kind = 'view'),
    'taps', count(*) filter (where kind = 'tap'),
    'people', count(distinct who) filter (where kind = 'view'),
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', d.day, 'v', d.v, 't', d.t) order by d.day)
      from (select day, count(*) filter (where kind = 'view') v, count(*) filter (where kind = 'tap') t
            from public.ad_marks where ad_id = aid group by day) d), '[]'::jsonb))
  into r from public.ad_marks where ad_id = aid;
  return r;
end $$;
revoke all on function public.ad_results(uuid) from public, anon;
grant execute on function public.ad_results(uuid) to authenticated;

select 'Part 2 done. Now run part 3.' as result;
