-- Smokies Live update 33, part 1 of 2: the nudity check for photos and videos.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then part 2.
-- Safe to run again. Run it after update 20 (report and block) and update 30 (safety locks).
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- How it works:
--  * The app checks every photo and video on the phone before it uploads (guard.js).
--  * Someone could skip the app and upload straight to storage, so a server check looks at every
--    new file too (scripts/photo_check.py, run by GitHub). The server has the final say.
--  * When the server finds nudity it deletes the file, hides the post (or clears the profile
--    photo, chat photo, check-in photo or business picture) and puts a note on the moderator
--    Reports page. 3 in 30 days pauses that person's uploads until a moderator looks.

-- what the server check decided about each file (no app access; only the checker reads it)
create table if not exists public.media_checks (
  bucket text not null,
  name text not null,
  owner uuid,
  verdict text not null check (verdict in ('ok', 'blocked', 'forgiven', 'gone', 'error')),
  tries int not null default 1,
  detail jsonb,
  checked_at timestamptz not null default now(),
  primary key (bucket, name)
);
create index if not exists media_checks_owner_idx on public.media_checks (owner, verdict, checked_at);
-- times the phone check stopped someone, so moderators see repeat tries
create table if not exists public.media_tries (
  id bigserial primary key,
  user_id uuid not null,
  what text,
  at timestamptz not null default now()
);
create index if not exists media_tries_user_idx on public.media_tries (user_id, at);
-- people whose uploads are paused until a moderator looks
create table if not exists public.upload_pauses (
  user_id uuid primary key,
  since timestamptz not null default now(),
  reason text
);
alter table public.media_checks enable row level security;
alter table public.media_tries enable row level security;
alter table public.upload_pauses enable row level security;
revoke all on public.media_checks, public.media_tries, public.upload_pauses from anon, authenticated;

-- the buckets people upload to
create or replace function public.checked_buckets() returns text[] language sql immutable as $$
  select array['photos', 'group-photos', 'chat-media', 'checkin-photos'] $$;

-- new or replaced files the server hasn't looked at yet (last 3 days), oldest first
create or replace function public.photo_check_todo(lim int default 40)
returns table (bucket text, name text, mime text, size bigint)
language sql stable security definer set search_path = public, storage as $$
  select o.bucket_id, o.name, o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint
  from storage.objects o
  left join public.media_checks c on c.bucket = o.bucket_id and c.name = o.name
  where o.bucket_id = any(public.checked_buckets())
    and coalesce(o.updated_at, o.created_at) > now() - interval '3 days'
    and (c.name is null
         or (c.verdict <> 'error' and coalesce(o.updated_at, o.created_at) > c.checked_at)  -- replaced since
         or (c.verdict = 'error' and c.tries < 3))
  order by coalesce(o.updated_at, o.created_at)
  limit least(greatest(lim, 1), 200) $$;

-- who uploaded a file: storage's owner, or the folder name for buckets that use your id as the folder
create or replace function public.file_owner(p_bucket text, p_name text) returns uuid
language plpgsql stable security definer set search_path = public, storage as $$
declare o jsonb; who uuid;
begin
  select to_jsonb(x) into o from storage.objects x where x.bucket_id = p_bucket and x.name = p_name limit 1;
  begin who := coalesce(nullif(o ->> 'owner_id', '')::uuid, nullif(o ->> 'owner', '')::uuid); exception when others then who := null; end;
  if who is null and p_bucket in ('photos', 'checkin-photos') then
    begin who := split_part(p_name, '/', 1)::uuid; exception when others then who := null; end;
  end if;
  return who;
end $$;

-- take a blocked file out of everything that shows it
create or replace function public.unlink_file(p_bucket text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare ref text := case p_bucket
  when 'photos' then 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/' || p_name
  when 'group-photos' then 'gp:' || p_name else p_name end;
begin
  if p_bucket in ('photos', 'group-photos') then
    begin update public.posts set hidden = true where split_part(image_url, '?', 1) = ref or split_part(video_url, '?', 1) = ref;
    exception when undefined_column then delete from public.posts where split_part(image_url, '?', 1) = ref or split_part(video_url, '?', 1) = ref; end;
  end if;
  if p_bucket = 'photos' then
    update public.profiles set avatar_url = null where split_part(avatar_url, '?', 1) = ref;
    begin update public.businesses set logo_url = null where split_part(logo_url, '?', 1) = ref;
          update public.businesses set cover_url = null where split_part(cover_url, '?', 1) = ref;
          update public.deals set image_url = null where split_part(image_url, '?', 1) = ref;
    exception when undefined_table or undefined_column then null; end;
  end if;
  if p_bucket = 'checkin-photos' then
    begin update public.checkins set photo_path = null where photo_path = p_name;
    exception when undefined_table or undefined_column then null; end;
  end if;
  if p_bucket = 'chat-media' then
    begin update public.dm_messages set media_path = null, media_meta = coalesce(media_meta, '{}') - 'poster',
              body = case when coalesce(trim(body), '') = '' then '(photo removed by the safety check)' else body end
            where media_path = p_name or media_meta ->> 'poster' = p_name;
    exception when undefined_table or undefined_column then null; end;
    begin update public.group_messages set media_path = null, media_meta = coalesce(media_meta, '{}') - 'poster',
              body = case when coalesce(trim(body), '') = '' then '(photo removed by the safety check)' else body end
            where media_path = p_name or media_meta ->> 'poster' = p_name;
    exception when undefined_table or undefined_column then null; end;
  end if;
end $$;

-- a note for moderators about one person (shows on the Reports page as a report about the account)
create or replace function public.photo_check_note(who uuid, why text) returns void
language plpgsql security definer set search_path = public as $$
declare modr uuid;
begin
  if who is null then return; end if;
  select m.user_id into modr from public.moderators m where m.user_id <> who limit 1;
  if modr is null then return; end if;
  begin
    insert into public.reports (user_id, kind, target_user, reason) values (modr, 'user', who, why);
  exception when others then null; end;
  -- one card per person: an open card gets the newest count
  update public.reports set reason = left(why, 300)
   where kind = 'user' and target_id = who::text and user_id = modr and status = 'open';
exception when undefined_table or undefined_column then null;  -- update 20 not run yet
end $$;

revoke all on function public.photo_check_todo(int), public.file_owner(text, text), public.unlink_file(text, text),
  public.photo_check_note(uuid, text) from public, anon, authenticated;
