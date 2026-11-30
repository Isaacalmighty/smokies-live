-- Smokies Live update 13: check-ins ("I'm here") and your list of places you've been.
-- Paste into Supabase > SQL Editor > New query, then Run. Safe to run again.
--
-- How privacy works:
-- * A check-in is yours alone. Nobody else can read it: the database enforces it (row level security).
-- * It saves the PLACE you picked (a trail, an overlook, a restaurant), never your phone's live GPS trail.
-- * Check-in photos sit in a private folder only you can open.
-- * Sharing a check-in to the feed or a group makes a normal post, and that post follows the normal post rules.

create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  place_name text not null check (char_length(place_name) between 1 and 120),
  kind text check (kind is null or kind ~ '^[a-z]{1,16}$'),
  lng double precision not null check (lng between -180 and 180),
  lat double precision not null check (lat between -90 and 90),
  note text check (note is null or char_length(note) <= 500),
  photo_path text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{1,60}\.jpg$'),
  visited_on date not null default ((now() at time zone 'America/New_York')::date)
    check (visited_on >= date '1900-01-01'),
  created_at timestamptz not null default now()
);
create index if not exists checkins_by_user on public.checkins (user_id, visited_on desc);
alter table public.checkins enable row level security;

-- no visits from the future, and nobody can file one under someone else
create or replace function public.check_checkin() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.visited_on > (now() at time zone 'America/New_York')::date + 1 then
    raise exception 'A visit cannot be in the future';
  end if;
  if new.photo_path is not null and split_part(new.photo_path, '/', 1) <> new.user_id::text then
    raise exception 'That photo is not yours';
  end if;
  if tg_op = 'INSERT' then new.created_at := now(); else new.created_at := old.created_at; end if;
  return new;
end $$;
drop trigger if exists on_checkin_check on public.checkins;
create trigger on_checkin_check before insert or update on public.checkins
  for each row execute function public.check_checkin();

drop policy if exists "my check-ins" on public.checkins;
create policy "my check-ins" on public.checkins for select to authenticated using (user_id = auth.uid());
drop policy if exists "add my check-in" on public.checkins;
create policy "add my check-in" on public.checkins for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "edit my check-in" on public.checkins;
create policy "edit my check-in" on public.checkins for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "remove my check-in" on public.checkins;
create policy "remove my check-in" on public.checkins for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.checkins to authenticated;
revoke all on public.checkins from anon;

-- private photo folder: files live at {your id}/{name}.jpg and only you can open them
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checkin-photos', 'checkin-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];
drop policy if exists "my check-in photos" on storage.objects;
create policy "my check-in photos" on storage.objects for select to authenticated
  using (bucket_id = 'checkin-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "add my check-in photos" on storage.objects;
create policy "add my check-in photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'checkin-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "remove my check-in photos" on storage.objects;
create policy "remove my check-in photos" on storage.objects for delete to authenticated
  using (bucket_id = 'checkin-photos' and (storage.foldername(name))[1] = auth.uid()::text);

select 'Check-ins are ready' as done;
