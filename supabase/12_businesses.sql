-- Smokies Live update 12: local business pages and deals.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
--
-- What it adds:
--   businesses   one page per restaurant, shop, attraction or service. Anyone signed in can
--                make one, but nobody else sees it until the app's admin approves it, so fake
--                pages for someone else's business never go public. Renaming a page sends it
--                back for approval. The map's own place names are never touched.
--   deals        specials, deals, live music, hiring. Each one ends on its own (at most 30 days).
--   business_follows   people who follow a business see its deals first.
--   Moderators (the same public.moderators list as update 11, report and block) approve pages
--                and feature a business. Nobody can make themselves one from the app.
-- featured_until is room for paid "Featured" spots later. Only an admin can set it.

------------------------------------------------------------------------------------------------
-- who approves pages: the moderators from update 11 (created here too, so either order works)
------------------------------------------------------------------------------------------------
create table if not exists public.moderators (
  user_id uuid primary key references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.moderators enable row level security;
revoke all on public.moderators from anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.moderators where user_id = auth.uid())
$$;
grant execute on function public.is_admin() to anon, authenticated;

------------------------------------------------------------------------------------------------
-- business pages
------------------------------------------------------------------------------------------------
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  kind text not null default 'food' check (kind in ('food', 'shop', 'fun', 'stay', 'service')),
  about text check (char_length(about) <= 600),
  phone text check (phone ~ '^[0-9 ()+.-]{7,20}$'),
  website text check (website ~ '^https://' and char_length(website) <= 200),
  address text check (char_length(address) <= 120),
  town text check (char_length(town) <= 40),
  lng double precision check (lng between -86.5 and -80.5),
  lat double precision check (lat between 34.2 and 37.4),
  hours text[] check (hours is null or (array_length(hours, 1) = 7 and array_to_string(hours, ',') ~ '^((\d{4}-\d{4})?,){6}(\d{4}-\d{4})?$')),
  logo_url text check (logo_url ~ '^https://' and char_length(logo_url) <= 400),
  cover_url text check (cover_url ~ '^https://' and char_length(cover_url) <= 400),
  status text not null default 'pending' check (status in ('pending', 'live', 'hidden')),
  featured_until timestamptz,
  note text check (char_length(note) <= 200),   -- the admin's reason when a page is turned down
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists businesses_status_idx on public.businesses (status);
create index if not exists businesses_owner_idx on public.businesses (owner);

alter table public.businesses enable row level security;
drop policy if exists "see live pages" on public.businesses;
create policy "see live pages" on public.businesses for select using (status = 'live' or owner = auth.uid() or public.is_admin());
drop policy if exists "make your page" on public.businesses;
create policy "make your page" on public.businesses for insert to authenticated with check (owner = auth.uid());
drop policy if exists "edit your page" on public.businesses;
create policy "edit your page" on public.businesses for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists "delete your page" on public.businesses;
create policy "delete your page" on public.businesses for delete to authenticated using (owner = auth.uid() or public.is_admin());
revoke all on public.businesses from anon, authenticated;
grant select on public.businesses to anon, authenticated;
grant insert (name, kind, about, phone, website, address, town, lng, lat, hours, logo_url, cover_url) on public.businesses to authenticated;
grant update (name, kind, about, phone, website, address, town, lng, lat, hours, logo_url, cover_url) on public.businesses to authenticated;
grant delete on public.businesses to authenticated;

-- new pages start pending; a renamed page goes back for approval; at most 3 pages each
create or replace function public.business_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if (select count(*) from public.businesses where owner = new.owner) >= 3 then
      raise exception 'You can have up to 3 business pages';
    end if;
    if not public.is_admin() then new.status := 'pending'; new.featured_until := null; end if;
  elsif new.name is distinct from old.name and old.status = 'live' and not public.is_admin() then
    new.status := 'pending';
  end if;
  return new;
end $$;
drop trigger if exists business_guard on public.businesses;
create trigger business_guard before insert or update on public.businesses for each row execute function public.business_guard();

-- the admin's buttons: approve, turn down (with a reason), hide, feature for some days
create or replace function public.review_business(bid uuid, new_status text, why text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only a moderator can do that'; end if;
  if new_status not in ('pending', 'live', 'hidden') then raise exception 'Unknown status'; end if;
  update public.businesses set status = new_status, note = left(why, 200) where id = bid;
end $$;
create or replace function public.feature_business(bid uuid, days int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only a moderator can do that'; end if;
  update public.businesses set featured_until = case when days > 0 then now() + make_interval(days => least(days, 366)) end where id = bid;
end $$;
revoke all on function public.review_business(uuid, text, text) from public, anon;
revoke all on function public.feature_business(uuid, int) from public, anon;
grant execute on function public.review_business(uuid, text, text) to authenticated;
grant execute on function public.feature_business(uuid, int) to authenticated;

------------------------------------------------------------------------------------------------
-- deals and specials
------------------------------------------------------------------------------------------------
create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  kind text not null default 'deal' check (kind in ('deal', 'special', 'locals', 'music', 'hiring')),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  details text check (char_length(details) <= 400),
  image_url text check (image_url ~ '^https://' and char_length(image_url) <= 400),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '31 days')
);
create index if not exists deals_business_idx on public.deals (business_id, ends_at desc);
create index if not exists deals_ends_idx on public.deals (ends_at);

create or replace function public.owns_business(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses where id = bid and owner = auth.uid())
$$;
create or replace function public.business_live(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.businesses where id = bid and status = 'live')
$$;
grant execute on function public.owns_business(uuid) to anon, authenticated;
grant execute on function public.business_live(uuid) to anon, authenticated;

alter table public.deals enable row level security;
drop policy if exists "see deals" on public.deals;
create policy "see deals" on public.deals for select using (public.business_live(business_id) or public.owns_business(business_id) or public.is_admin());
drop policy if exists "post your deals" on public.deals;
create policy "post your deals" on public.deals for insert to authenticated with check (public.owns_business(business_id));
drop policy if exists "edit your deals" on public.deals;
create policy "edit your deals" on public.deals for update to authenticated using (public.owns_business(business_id)) with check (public.owns_business(business_id));
drop policy if exists "remove deals" on public.deals;
create policy "remove deals" on public.deals for delete to authenticated using (public.owns_business(business_id) or public.is_admin());
revoke all on public.deals from anon, authenticated;
grant select on public.deals to anon, authenticated;
grant insert (business_id, kind, title, details, image_url, starts_at, ends_at) on public.deals to authenticated;
grant update (kind, title, details, image_url, starts_at, ends_at) on public.deals to authenticated;
grant delete on public.deals to authenticated;

-- no flooding: 10 new deals a day and 20 running at once per business
create or replace function public.deal_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.title := btrim(new.title);
  if (select count(*) from public.deals where business_id = new.business_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That is 10 deals today. Try again tomorrow.';
  end if;
  if (select count(*) from public.deals where business_id = new.business_id and ends_at > now()) >= 20 then
    raise exception 'You have 20 deals running. Remove one first.';
  end if;
  return new;
end $$;
drop trigger if exists deal_guard on public.deals;
create trigger deal_guard before insert on public.deals for each row execute function public.deal_guard();

------------------------------------------------------------------------------------------------
-- follows
------------------------------------------------------------------------------------------------
create table if not exists public.business_follows (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, business_id)
);
alter table public.business_follows enable row level security;
drop policy if exists "your follows" on public.business_follows;
create policy "your follows" on public.business_follows for select using (user_id = auth.uid());
drop policy if exists "follow" on public.business_follows;
create policy "follow" on public.business_follows for insert to authenticated with check (user_id = auth.uid() and public.business_live(business_id));
drop policy if exists "unfollow" on public.business_follows;
create policy "unfollow" on public.business_follows for delete to authenticated using (user_id = auth.uid());
revoke all on public.business_follows from anon, authenticated;
grant select, insert, delete on public.business_follows to authenticated;

-- how many people follow a page (the count only, never who)
create or replace function public.follower_counts() returns table (business_id uuid, n bigint)
language sql stable security definer set search_path = public as $$
  select f.business_id, count(*) from public.business_follows f join public.businesses b on b.id = f.business_id
  where b.status = 'live' or b.owner = auth.uid() group by f.business_id
$$;
grant execute on function public.follower_counts() to anon, authenticated;

-- tidy up: deals that ended more than 2 weeks ago are deleted once a day (if pg_cron is on)
do $$ begin
  perform cron.schedule('deals-cleanup', '17 4 * * *', $c$delete from public.deals where ends_at < now() - interval '14 days'$c$);
exception when others then null; end $$;

-- live updates in the app when a deal is posted
do $$ begin alter publication supabase_realtime add table public.deals; exception when others then null; end $$;
