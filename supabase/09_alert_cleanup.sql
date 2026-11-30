-- Smokies Live update 9: alerts leave the database once they are a day old.
-- Neighbor reports (road closed, wreck, ice, flooding, smoke...) and outages are deleted after 1 day,
-- unless someone tapped "Still there" in the last day. Lost and found pets, sightings, trail reports,
-- people's own posts, group posts and memories are never touched. Runs every hour.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
create or replace function public.tidy_alerts() returns int language plpgsql security definer set search_path = public as $$
declare ids uuid[]; files text[]; n int := 0;
begin
  select array_agg(p.id),
         array_remove(array_remove(array_agg(split_part(split_part(p.image_url, '/object/public/photos/', 2), '?', 1)) || array_agg(split_part(split_part(p.video_url, '/object/public/photos/', 2), '?', 1)), ''), null)
    into ids, files
    from posts p
   where p.group_id is null and p.created_at < now() - interval '1 day'
     and ((p.tag like 'R:%' and p.tag not in ('R:lostpet', 'R:foundpet')) or p.tag like 'O:%')
     and not exists (select 1 from report_votes v where v.post_id = p.id and v.vote = 'still' and v.created_at > now() - interval '1 day');
  if ids is null then return 0; end if;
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

create extension if not exists pg_cron;
do $$ begin perform cron.unschedule('smokies-alert-tidy'); exception when others then null; end $$;
select cron.schedule('smokies-alert-tidy', '23 * * * *', $job$ select public.tidy_alerts() $job$);
select public.tidy_alerts() as alerts_removed_now;
