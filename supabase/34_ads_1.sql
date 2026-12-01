-- Smokies Live update 34, part 1 of 3: sponsored posts (ads from local businesses).
-- Run after update 12 (business pages). Paste all of this into Supabase > SQL Editor > New query, then press Run.
-- Safe to run again. If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- What it adds:
--   ads        a business owner "boosts" one of their own PUBLIC posts or one of their deals.
--              It waits for the admin's OK (public.moderators, same as business pages) before
--              anyone sees it, and ends on its own after 3, 7 or 14 days.
--   Only posts shared with everyone can be boosted: never family group, friends-only, hidden
--   posts or stories. The app re-checks this every time an ad is shown, so a post made
--   private later stops showing as an ad at once.
--   Owners never learn WHO saw their ad, only how many.

-- stand-ins so this works before update 20 (report and block); update 20 replaces them
do $$ begin
  if to_regclass('public.moderators') is null then
    create table public.moderators (user_id uuid primary key references public.profiles on delete cascade, created_at timestamptz not null default now());
    alter table public.moderators enable row level security;
    revoke all on public.moderators from anon, authenticated;
  end if;
  if to_regprocedure('public.is_admin()') is null then
    execute $f$create function public.is_admin() returns boolean language sql stable security definer set search_path = public as
      'select auth.uid() is not null and exists (select 1 from public.moderators where user_id = auth.uid())'$f$;
  end if;
  if to_regprocedure('public.is_banned(uuid)') is null then
    execute $f$create function public.is_banned(who uuid) returns boolean language sql stable as 'select false'$f$;
  end if;
end $$;

create table if not exists public.ads (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  owner uuid not null default auth.uid() references public.profiles on delete cascade,
  post_id uuid references public.posts on delete cascade,
  deal_id uuid references public.deals on delete set null,
  button text not null default 'learn' check (button in ('learn', 'deal', 'directions', 'call', 'website', 'menu', 'book')),
  reach_km int check (reach_km is null or reach_km in (8, 24, 48)),          -- about 5, 15, 30 miles; blank = everywhere
  audience text not null default 'all' check (audience in ('all', 'visitor', 'local')),
  interests text[] not null default '{}' check (cardinality(interests) <= 5),
  plan text not null default '7d' check (plan in ('3d', '7d', '14d')),
  price_cents int not null default 0,
  status text not null default 'pending' check (status in ('pending', 'live', 'rejected', 'ended')),
  paid boolean not null default false,
  pay_ref text check (char_length(pay_ref) <= 200),   -- room for a Stripe payment later
  note text check (char_length(note) <= 200),         -- the admin's reason when an ad is turned down
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (post_id is not null or deal_id is not null)
);
alter table public.ads drop constraint if exists ads_reach_km_check;
alter table public.ads add constraint ads_reach_km_check check (reach_km is null or reach_km in (8, 24, 48));
create index if not exists ads_live_idx on public.ads (status, ends_at);
create index if not exists ads_business_idx on public.ads (business_id, created_at desc);

alter table public.ads enable row level security;
drop policy if exists "see your ads" on public.ads;
create policy "see your ads" on public.ads for select to authenticated using (owner = auth.uid() or public.is_admin());
drop policy if exists "boost your post" on public.ads;
create policy "boost your post" on public.ads for insert to authenticated with check (owner = auth.uid());
drop policy if exists "remove a waiting ad" on public.ads;
create policy "remove a waiting ad" on public.ads for delete to authenticated using ((owner = auth.uid() and status in ('pending', 'rejected')) or public.is_admin());
revoke all on public.ads from anon, authenticated;
grant select, delete on public.ads to authenticated;
grant insert (business_id, post_id, deal_id, button, reach_km, audience, interests, plan) on public.ads to authenticated;

-- price and length of each plan (change the numbers here to change prices)
create or replace function public.ad_plan_days(p text) returns int language sql immutable as
  $$ select case p when '3d' then 3 when '7d' then 7 when '14d' then 14 end $$;
create or replace function public.ad_plan_cents(p text) returns int language sql immutable as
  $$ select case p when '3d' then 500 when '7d' then 1000 when '14d' then 2500 end $$;

-- is this post one that may be shown as an ad? (shared with everyone, not hidden, not a story or report, by this person)
create or replace function public.ad_post_ok(pid uuid, who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.posts p where p.id = pid and p.user_id = who and not p.hidden
    and (to_jsonb(p)->>'group_id') is null
    and coalesce((to_jsonb(p)->>'friends_only')::boolean, false) = false
    and (to_jsonb(p)->>'repost_of') is null
    and coalesce(p.tag, '') !~ '^(story|R:)')
$$;
revoke all on function public.ad_post_ok(uuid, uuid) from public, anon, authenticated;

create or replace function public.ad_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.businesses;
begin
  if tg_op = 'UPDATE' then new.updated_at := now(); return new; end if;
  new.owner := auth.uid();
  if new.owner is null or public.is_banned(new.owner) then raise exception 'Sign in to boost a post'; end if;
  select * into b from public.businesses where id = new.business_id;
  if b.id is null or b.owner <> new.owner then raise exception 'You can only boost for your own business'; end if;
  if b.status <> 'live' then raise exception 'Your business page needs to be approved first'; end if;
  if new.post_id is not null and not public.ad_post_ok(new.post_id, new.owner) then
    raise exception 'Only your own posts shared with everyone can be boosted (not family, friends-only or stories)';
  end if;
  if new.deal_id is not null and not exists (select 1 from public.deals d where d.id = new.deal_id and d.business_id = b.id and d.ends_at > now()) then
    raise exception 'That deal is not running';
  end if;
  if new.reach_km is not null and b.lng is null then new.reach_km := null; end if;  -- no spot on the map: show everywhere
  new.interests := coalesce((select array_agg(distinct lower(t)) from unnest(new.interests) t where lower(t) ~ '^[a-z][a-z0-9_]{1,29}$'), '{}');
  if (select count(*) from public.ads a where a.business_id = b.id and (a.status = 'pending' or (a.status = 'live' and a.ends_at > now()))) >= 5 then
    raise exception 'Up to 5 ads at a time for one business';
  end if;
  if (select count(*) from public.ads a where a.owner = new.owner and a.created_at > now() - interval '1 day') >= 10 then
    raise exception 'That''s a lot of ads today. Try again tomorrow';
  end if;
  new.status := 'pending'; new.paid := false; new.pay_ref := null; new.note := null;
  new.starts_at := null; new.ends_at := null; new.created_at := now(); new.updated_at := now();
  new.price_cents := public.ad_plan_cents(new.plan);
  return new;
end $$;
drop trigger if exists ad_guard on public.ads;
create trigger ad_guard before insert or update on public.ads for each row execute function public.ad_guard();

select 'Part 1 done. Now run part 2.' as result;
