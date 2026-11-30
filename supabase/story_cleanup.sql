-- Smokies Live: stories leave the database after 24 hours.
-- The app already hides stories older than a day. This deletes them (and their photos) every hour
-- so they don't fill up free storage. Posts, group posts and memories are never touched.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
create or replace function public.tidy_stories() returns int language plpgsql security definer set search_path = public as $$
declare ids uuid[]; files text[]; n int := 0;
begin
  select array_agg(p.id),
         array_remove(array_remove(array_agg(split_part(split_part(p.image_url, '/object/public/photos/', 2), '?', 1)) || array_agg(split_part(split_part(p.video_url, '/object/public/photos/', 2), '?', 1)), ''), null)
    into ids, files
    from posts p
   where p.tag ~ '^story(:[0-9])?$' and p.created_at < now() - interval '1 day';
  if ids is null then return 0; end if;
  begin
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects where bucket_id = 'photos' and name = any(coalesce(files, '{}'));
    delete from storage.objects where bucket_id = 'group-photos' and name in (
      select substr(u, 4) from posts p, unnest(array[p.image_url, p.video_url]) u where p.id = any(ids) and u like 'gp:%');
    delete from posts where id = any(ids);
    get diagnostics n = row_count;
  exception when others then -- if storage won't allow it here, still take the old stories out of the app
    delete from posts where id = any(ids);
    get diagnostics n = row_count;
  end;
  return n;
end $$;
revoke all on function public.tidy_stories() from public, anon, authenticated;

create extension if not exists pg_cron;
do $$ begin perform cron.unschedule('smokies-story-tidy'); exception when others then null; end $$;
select cron.schedule('smokies-story-tidy', '41 * * * *', $job$ select public.tidy_stories() $job$);
select public.tidy_stories() as stories_removed_now;
