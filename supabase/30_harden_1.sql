-- Smokies Live update 30, part 1 of 3: safety locks.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Then parts 2 and 3, in order.
-- Safe to run again. Run it after update 20 (report and block).
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- What it fixes:
--  * The server now sets the time on everything people post. Before, a phone could send its own
--    time, so a fake "road closed" report dated next year would sit at the top forever, and
--    message, deal and report limits could be dodged by back-dating.
--  * A post a moderator took down stays down. Before, its author could quietly switch it back on.
--  * Photo and video links on posts and profiles must point at that person's own
--    uploads. Before, someone could paste any web address (to log who looks at it), or point a
--    short-lived post at someone else's photo so the clean-up would delete that person's photo.

------------------------------------------------------------------------------------------------
-- 1. SERVER TIME
------------------------------------------------------------------------------------------------
create or replace function public.stamp_created() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') then  -- people using the app (the server's own jobs keep their times)
    if tg_op = 'INSERT' or tg_argv[0] = 'touch' then new.created_at := now();
    else new.created_at := old.created_at; end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['posts', 'comments', 'likes', 'reports', 'dm_messages', 'group_messages', 'report_votes',
    'event_going', 'businesses', 'deals', 'business_follows', 'profiles', 'groups', 'blocks'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists aa_stamp_created on public.%I', t);
      -- a changed "Still there" answer counts as new; everything else keeps its first time
      execute format('create trigger aa_stamp_created before insert or update on public.%I for each row execute function public.stamp_created(%L)',
        t, case when t = 'report_votes' then 'touch' else 'keep' end);
    end if;
  end loop;
end $$;

------------------------------------------------------------------------------------------------
-- 2. PHOTO AND VIDEO LINKS MUST BE YOUR OWN UPLOADS
------------------------------------------------------------------------------------------------
-- a public photo in this person's own folder of the photos bucket
create or replace function public.own_photo(url text, folder text) returns boolean
language sql immutable as $$
  select url is null or (folder is not null and url ~ ('^https://uamuqhkpbszogmdusfqr\.supabase\.co/storage/v1/object/public/photos/'
    || folder || '/[A-Za-z0-9._~-]+$'));
$$;
-- for posts: your own public folder, or the private folder of the group the post is in
create or replace function public.post_media_ok(url text, uid uuid, gid uuid) returns boolean
language sql immutable as $$
  select url is null or public.own_photo(url, uid::text) or (gid is not null and url ~ ('^gp:' || gid::text || '/[A-Za-z0-9._~-]+$'));
$$;

create or replace function public.post_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;  -- moderator tools and clean-up jobs
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.hidden := old.hidden;  -- taken down stays down; only a moderator can bring it back
  end if;
  if tg_op = 'INSERT' or new.image_url is distinct from old.image_url or new.video_url is distinct from old.video_url then
    if not (public.post_media_ok(new.image_url, new.user_id, new.group_id) and public.post_media_ok(new.video_url, new.user_id, new.group_id)) then
      raise exception 'Photos and videos have to be added from the app';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ab_post_guard on public.posts;
create trigger ab_post_guard before insert or update on public.posts for each row execute function public.post_guard();

create or replace function public.profile_photo_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and new.avatar_url is distinct from old.avatar_url
     and not public.own_photo(new.avatar_url, new.id::text) then
    raise exception 'Profile photos have to be added from the app';
  end if;
  new.id := old.id;
  return new;
end $$;
drop trigger if exists ab_profile_photo_guard on public.profiles;
create trigger ab_profile_photo_guard before update on public.profiles for each row execute function public.profile_photo_guard();

------------------------------------------------------------------------------------------------
-- 3. THE HOURLY CLEAN-UP ONLY DELETES THE AUTHOR'S OWN FILES
------------------------------------------------------------------------------------------------
create or replace function public.tidy_alerts() returns int language plpgsql security definer set search_path = public as $$
declare ids uuid[]; files text[]; n int := 0;
begin
  select array_agg(p.id) into ids
    from posts p
   where p.group_id is null and p.created_at < now() - interval '1 day'
     and ((p.tag like 'R:%' and p.tag not in ('R:lostpet', 'R:foundpet')) or p.tag like 'O:%')
     and not exists (select 1 from report_votes v where v.post_id = p.id and v.vote = 'still' and v.created_at > now() - interval '1 day');
  if ids is null then return 0; end if;
  select array_agg(f) into files
    from posts p, unnest(array[split_part(split_part(p.image_url, '/object/public/photos/', 2), '?', 1),
                               split_part(split_part(p.video_url, '/object/public/photos/', 2), '?', 1)]) f
   where p.id = any(ids) and f like p.user_id::text || '/%' and f not like '%..%';
  begin -- remove the photos too
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects where bucket_id = 'photos' and name = any(coalesce(files, '{}'));
    delete from posts where id = any(ids);
    get diagnostics n = row_count;
  exception when others then -- if storage won't allow it here, delete the ones without photos; the hourly news tidy takes the rest
    delete from posts where id = any(ids) and image_url is null and video_url is null;
    get diagnostics n = row_count;
  end;
  return n;
end $$;
revoke all on function public.tidy_alerts() from public, anon, authenticated;

select 'Part 1 of 3 is done' as done;
