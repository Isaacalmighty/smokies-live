-- Smokies Live update 50, part 1 of 4: numbers for the owner page.
-- The app adds 1 to a daily count when someone opens it (once a day per phone, and once a day per
-- account). Only totals are kept: no pages, no posts, no messages, no exact places, nothing private.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.

-- how many people opened the app each day, by kind (signed in or not), how (website, installed, phone app) and home town
create table if not exists public.owner_daily (
  day date not null,
  kind text not null check (kind in ('visitor', 'member')),
  mode text not null check (mode in ('web', 'app', 'phone')),
  town text not null default '' check (char_length(town) <= 30),
  n int not null default 0,
  primary key (day, kind, mode, town)
);
-- which accounts were active on a day, only so one person on two phones counts once
create table if not exists public.owner_active (
  day date not null,
  user_id uuid not null references auth.users on delete cascade,
  primary key (day, user_id)
);
-- one line a day: how full the database and file storage are, so the page can draw the trend
create table if not exists public.owner_snapshots (
  day date primary key,
  db_bytes bigint,
  file_bytes bigint,
  files int,
  people int,
  created_at timestamptz not null default now()
);
alter table public.owner_daily enable row level security;
alter table public.owner_active enable row level security;
alter table public.owner_snapshots enable row level security;
revoke all on public.owner_daily, public.owner_active, public.owner_snapshots from anon, authenticated;

-- the app calls this once a day. Signed-in people count once a day however many phones they use.
create or replace function public.owner_ping(p_mode text default 'web', p_town text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'America/New_York')::date;
  m text := case when p_mode in ('web', 'app', 'phone') then p_mode else 'web' end;
  t text := btrim(left(regexp_replace(coalesce(p_town, ''), '[^A-Za-z .''-]', '', 'g'), 30));
  k text := 'visitor';
begin
  -- a made-up town name can't fill the list: after 60 different towns in a day, new ones count as Other
  if t <> '' and not exists (select 1 from owner_daily where day = d and town = t)
     and (select count(distinct town) from owner_daily where day = d) >= 60 then t := 'Other'; end if;
  if auth.uid() is not null then
    insert into owner_active (day, user_id) values (d, auth.uid()) on conflict do nothing;
    if not found then return; end if; -- already counted today
    k := 'member';
  end if;
  insert into owner_daily (day, kind, mode, town, n) values (d, k, m, t, 1)
  on conflict (day, kind, mode, town) do update set n = owner_daily.n + 1;
end $$;
revoke all on function public.owner_ping(text, text) from public;
grant execute on function public.owner_ping(text, text) to anon, authenticated;

-- videos can be up to a minute (the app trims longer ones; this stops anyone skipping the app)
create or replace function public.video_length_guard() returns trigger language plpgsql as $$
declare dur numeric;
begin
  if current_user not in ('anon', 'authenticated') or new.video_meta is null then return new; end if;
  begin dur := (new.video_meta ->> 'dur')::numeric; exception when others then dur := null; end;
  if dur > 61 then raise exception 'Videos can be up to a minute long'; end if;
  return new;
end $$;
drop trigger if exists video_length_guard on public.posts;
create trigger video_length_guard before insert or update of video_meta on public.posts
  for each row execute function public.video_length_guard();

select 'Part 1 of 4 is done' as done;
