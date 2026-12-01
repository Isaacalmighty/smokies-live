-- Smokies Live update 50, part 2 of 4: make sure the clean-up rules really happen, on the server.
--   stories leave after 24 hours, news after 7 days, sightings, trail reports and lost/found pets
--   after 14 days, opened or expired 👻 snap files are deleted, and a daily size snapshot is saved.
-- People's own posts, group posts, memories, board posts, events and saved chat photos are never touched.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.

-- delete posts and the files in their author's own folder (a post can't point the clean-up at someone else's photo)
create or replace function public.owner_drop_posts(ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare files text[]; n int := 0;
begin
  if ids is null or cardinality(ids) = 0 then return 0; end if;
  select array_agg(f) into files
    from posts p, unnest(array[split_part(split_part(p.image_url, '/object/public/photos/', 2), '?', 1),
                               split_part(split_part(p.video_url, '/object/public/photos/', 2), '?', 1)]) f
   where p.id = any(ids) and f like p.user_id::text || '/%' and f not like '%..%';
  begin
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects where bucket_id = 'photos' and name = any(coalesce(files, '{}'));
    delete from storage.objects o where o.bucket_id = 'group-photos' and exists (
      select 1 from posts p, unnest(array[p.image_url, p.video_url]) u
       where p.id = any(ids) and u like 'gp:%' and substr(u, 4) = o.name and o.owner = p.user_id and o.name like p.group_id::text || '/%');
  exception when others then null; -- storage said no: still take the posts out of the app
  end;
  delete from posts where id = any(ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.owner_drop_posts(uuid[]) from public, anon, authenticated;

-- stories: gone after 24 hours (same rule as story_cleanup.sql, now part of the hourly clean-up)
create or replace function public.tidy_stories() returns int
language plpgsql security definer set search_path = public as $$
begin
  return public.owner_drop_posts((select array_agg(id) from posts
    where tag ~ '^story(:[0-9])?$' and created_at < now() - interval '1 day'));
end $$;
revoke all on function public.tidy_stories() from public, anon, authenticated;

create or replace function public.owner_tidy() returns jsonb
language plpgsql security definer set search_path = public, storage as $$
declare out jsonb := '{}'; n int; files text[];
begin
  out := out || jsonb_build_object('stories', public.tidy_stories());

  -- sightings (W:), trail reports (T:) and lost/found pets: 14 days, public posts only
  n := public.owner_drop_posts((select array_agg(id) from (select id from posts
    where group_id is null and created_at < now() - interval '14 days'
      and (tag like 'W:%' or tag like 'T:%' or tag like 'P:%' or tag in ('R:lostpet', 'R:foundpet'))
    limit 500) x));
  out := out || jsonb_build_object('sightings_pets_trails', n);

  -- news: the feed shows 3 days, the database keeps 7
  begin
    delete from news_items where published < now() - interval '7 days';
    get diagnostics n = row_count; out := out || jsonb_build_object('news', n);
  exception when undefined_table then null; end;

  -- 👻 snaps that are gone (opened by everyone, or not opened in 7 days): delete the file now,
  -- instead of waiting for someone to open the chat again. Saved snaps are never gone.
  begin
    execute $q$ select array_agg(f) from (
        select unnest(public.snap_files(media_path, media_meta)) f from public.dm_messages
         where gone and once and media_path is not null
        union all
        select unnest(public.snap_files(media_path, media_meta)) from public.group_messages
         where gone and once and media_path is not null) x $q$ into files;
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects where bucket_id = 'chat-media' and name = any(coalesce(files, '{}'));
    get diagnostics n = row_count; out := out || jsonb_build_object('snap_files', n);
  exception when others then out := out || jsonb_build_object('snap_files', 'skipped');
  end;

  -- the "who was active" list is only needed for a year of charts
  delete from owner_active where day < current_date - 400;

  -- today's size snapshot
  insert into owner_snapshots (day, db_bytes, file_bytes, files, people)
  select (now() at time zone 'America/New_York')::date, pg_database_size(current_database()),
         coalesce(sum((o.metadata ->> 'size')::bigint), 0), count(o.*), (select count(*) from public.profiles)
    from storage.objects o
  on conflict (day) do update set db_bytes = excluded.db_bytes, file_bytes = excluded.file_bytes,
    files = excluded.files, people = excluded.people, created_at = now();
  return out;
end $$;
revoke all on function public.owner_tidy() from public, anon, authenticated;

-- every hour. The old separate story job is folded in here.
create extension if not exists pg_cron;
do $$ begin perform cron.unschedule('smokies-story-tidy'); exception when others then null; end $$;
do $$ begin perform cron.unschedule('smokies-owner-tidy'); exception when others then null; end $$;
select cron.schedule('smokies-owner-tidy', '53 * * * *', $job$ select public.owner_tidy() $job$);

select 'Part 2 of 4 is done. Cleaned up just now: ' || public.owner_tidy()::text as done;
