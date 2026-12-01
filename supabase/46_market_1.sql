-- Smokies Live update 46, part 1 of 2: the Marketplace (buy, sell, give away, looking for).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then part 2.
-- Safe to run again. Run it after update 30 (safety locks).
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- How it works:
--  * Every listing is an ordinary post (tag S:sell, S:free or S:wanted) plus one row here with the
--    price, town and status. So everything that already protects posts protects listings too:
--    Report, Block, 3 reports hide it, moderators remove it, the photo check, posting limits.
--  * No money moves through the app. People message each other and meet up.
--  * Listings end after 30 days unless the seller taps Renew. Sold and ended listings are
--    deleted 30 days later.
--  * No web links in listings (a common scam trick), at most 25 listings up at once,
--    10 new a day (3 a day for accounts less than a day old).

create table if not exists public.listings (
  post_id uuid primary key references public.posts on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  kind text not null default 'sell' check (kind in ('sell', 'free', 'wanted')),
  category text not null default 'other' check (category in
    ('home', 'furniture', 'tools', 'outdoor', 'kids', 'clothes', 'electronics', 'vehicles', 'farm', 'tickets', 'other')),
  title text not null check (char_length(title) between 2 and 80),
  price int check (price between 0 and 1000000),          -- whole dollars; 0 for free things
  condition text check (condition in ('new', 'like_new', 'good', 'fair', 'parts')),
  town text check (char_length(town) <= 40),
  photos text[] not null default '{}' check (cardinality(photos) <= 5),  -- extra photos; the first is the post's photo
  status text not null default 'active' check (status in ('active', 'pending', 'sold')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  sold_at timestamptz
);
create index if not exists listings_browse_idx on public.listings (status, expires_at desc);
create index if not exists listings_user_idx on public.listings (user_id, created_at desc);

-- the rules the phone can't get around
create or replace function public.listing_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.posts; n int; age interval; cap int;
begin
  if coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then return new; end if;  -- moderator tools and clean-up jobs
  if tg_op = 'INSERT' then
    select * into p from public.posts where id = new.post_id;
    if p.id is null or p.user_id is distinct from auth.uid() then raise exception 'That listing is not yours'; end if;
    if p.group_id is not null or p.friends_only or coalesce(p.tag, '') !~ '^S:(sell|free|wanted)$' then
      raise exception 'Listings go in the Marketplace for everyone';
    end if;
    if coalesce(p.caption, '') ~* '(https?://|www\.|\m[a-z0-9-]+\.(com|net|org|co|ly|io|me|link|site|xyz)\M)' then
      raise exception 'Please leave web links out of listings. Buyers can message you instead.';
    end if;
    new.user_id := auth.uid(); new.created_at := now(); new.expires_at := now() + interval '30 days';
    new.status := 'active'; new.sold_at := null;
    select now() - created_at into age from auth.users where id = auth.uid();
    select count(*) into n from public.listings where user_id = auth.uid() and created_at > now() - interval '1 day';
    cap := 10; if coalesce(age, interval '0') < interval '1 day' then cap := 3; end if;
    if n >= cap then
      raise exception 'That is a lot of listings for one day. Try again tomorrow.';
    end if;
    select count(*) into n from public.listings where user_id = auth.uid() and status <> 'sold' and expires_at > now();
    if n >= 25 then raise exception 'You have 25 listings up. Mark some as sold or delete them first.'; end if;
  else
    new.post_id := old.post_id; new.user_id := old.user_id; new.created_at := old.created_at;
    -- Renew: never more than 30 days from now
    new.expires_at := least(new.expires_at, now() + interval '30 days');
    if new.expires_at < old.expires_at then new.expires_at := old.expires_at; end if;
    if new.status = 'sold' and old.status <> 'sold' then new.sold_at := now();
    elsif new.status <> 'sold' then new.sold_at := null;
    else new.sold_at := old.sold_at; end if;
  end if;
  if new.title ~* '(https?://|www\.)' then raise exception 'Please leave web links out of listings.'; end if;
  new.title := btrim(regexp_replace(new.title, '\s+', ' ', 'g'));
  if new.kind = 'free' then new.price := 0; end if;
  if new.kind = 'sell' and new.price is null then raise exception 'Add a price (or choose Give away)'; end if;
  if exists (select 1 from unnest(new.photos) u where not public.own_photo(u, new.user_id::text)) then
    raise exception 'Photos have to be added from the app';
  end if;
  return new;
end $$;
drop trigger if exists ab_listing_guard on public.listings;
create trigger ab_listing_guard before insert or update on public.listings for each row execute function public.listing_guard();

-- the words of a listing can't sneak a link in later either
create or replace function public.listing_post_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and coalesce(new.tag, '') ~ '^S:'
     and coalesce(new.caption, '') ~* '(https?://|www\.|\m[a-z0-9-]+\.(com|net|org|co|ly|io|me|link|site|xyz)\M)' then
    raise exception 'Please leave web links out of listings. Buyers can message you instead.';
  end if;
  if current_user in ('anon', 'authenticated') and coalesce(new.tag, '') ~ '^S:' and (new.group_id is not null or new.friends_only or new.video_url is not null) then
    raise exception 'Listings go in the Marketplace for everyone, with photos';
  end if;
  return new;
end $$;
drop trigger if exists ae_listing_post_guard on public.posts;
create trigger ae_listing_post_guard before insert or update of caption, tag, group_id, friends_only, video_url on public.posts
  for each row execute function public.listing_post_guard();

alter table public.listings enable row level security;
-- you see a listing exactly when you can see its post (so hidden, removed and blocked people's listings disappear)
drop policy if exists "listings readable" on public.listings;
create policy "listings readable" on public.listings for select using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "list your own" on public.listings;
create policy "list your own" on public.listings for insert to authenticated with check (user_id = auth.uid() and not public.is_banned(auth.uid()));
drop policy if exists "edit your own listing" on public.listings;
create policy "edit your own listing" on public.listings for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "delete your own listing" on public.listings;
create policy "delete your own listing" on public.listings for delete to authenticated using (user_id = auth.uid());
revoke all on public.listings from anon;
grant select on public.listings to anon;
grant select, insert, update, delete on public.listings to authenticated;

select 'Part 1 done. Now run part 2.' as next_step;
