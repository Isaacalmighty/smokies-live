-- Smokies Live update 62: up to 10 photos in one post (swipe through them), and at most 4 posts an hour.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Run it after update 61. The last line says END OF 62.
--
--  1. A post can carry up to 9 more photos after its first one (a "carousel", like Instagram).
--     Each extra photo has to be the poster's own upload, the same rule as the first photo.
--  2. Each account can share at most 4 posts in an hour. Stories don't count. A carousel is one post,
--     so someone with lots of photos puts them in one post. Moderators have no limit.
--  3. The clean-up and the photo safety check know about the extra photos too.

-- 1. the extra photos
alter table public.posts add column if not exists more_images text[];
do $$ begin
  alter table public.posts add constraint posts_more_images_max check (more_images is null or cardinality(more_images) <= 9);
exception when duplicate_object then null; end $$;

create or replace function public.post_guard() returns trigger
language plpgsql set search_path = public as $$
declare u text;
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;  -- moderator tools and clean-up jobs
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.hidden := old.hidden;  -- taken down stays down; only a moderator can bring it back
  end if;
  if tg_op = 'INSERT' or new.image_url is distinct from old.image_url or new.video_url is distinct from old.video_url
     or new.more_images is distinct from old.more_images then
    if not (public.post_media_ok(new.image_url, new.user_id, new.group_id) and public.post_media_ok(new.video_url, new.user_id, new.group_id)) then
      raise exception 'Photos and videos have to be added from the app';
    end if;
    if new.more_images is not null then
      if new.image_url is null or new.video_url is not null then raise exception 'Extra photos go with a photo post'; end if;
      foreach u in array new.more_images loop
        if u is null or not public.post_media_ok(u, new.user_id, new.group_id) then
          raise exception 'Photos and videos have to be added from the app';
        end if;
      end loop;
    end if;
  end if;
  return new;
end $$;

-- the app reads posts through this view: same columns as before, plus the extra photos at the end
create or replace view public.post_feed with (security_invoker = on) as
 select p.id, p.user_id, p.caption, p.tag, p.image_url, p.place_name, p.lng, p.lat, p.hidden, p.created_at,
    p.group_id, p.video_url, p.video_meta, p.tagged, p.friends_only, p.repost_of, p.hashtags,
    pr.handle, pr.name, pr.avatar_url,
    (select count(*) from public.likes l where l.post_id = p.id)::integer as like_count,
    (select count(*) from public.comments c where c.post_id = p.id)::integer as comment_count,
    (select count(*) from public.posts r where r.repost_of = p.id)::integer as repost_count,
    p.more_images
   from public.posts p join public.profiles pr on pr.id = p.user_id;

-- 2. four posts an hour (stories don't count; a carousel is one post)
create or replace function public.post_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; oldest timestamptz; mins int;
begin
  if coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then return new; end if;
  if coalesce(new.tag, '') ~ '^story' or public.is_moderator() then return new; end if;
  select count(*), min(created_at) into n, oldest from public.posts
   where user_id = new.user_id and created_at > now() - interval '1 hour' and coalesce(tag, '') !~ '^story';
  if n >= 4 then
    mins := greatest(1, ceil(extract(epoch from (oldest + interval '1 hour' - now())) / 60)::int);
    raise exception 'You''ve shared 4 posts in the last hour. You can post again in % min. Tip: put up to 10 photos in one post.', mins;
  end if;
  return new;
end $$;
drop trigger if exists ad_post_limit on public.posts;
create trigger ad_post_limit before insert on public.posts for each row execute function public.post_limit();

-- 3a. clean-up: delete the extra photos with the post (only files in the author's own folder or the post's group)
create or replace function public.owner_drop_posts(ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare files text[]; n int := 0;
begin
  if ids is null or cardinality(ids) = 0 then return 0; end if;
  select array_agg(f) into files
    from posts p, unnest(array[p.image_url, p.video_url] || coalesce(p.more_images, '{}')) u,
         lateral (select split_part(split_part(u, '/object/public/photos/', 2), '?', 1) as f) x
   where p.id = any(ids) and f like p.user_id::text || '/%' and f not like '%..%';
  begin
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects where bucket_id = 'photos' and name = any(coalesce(files, '{}'));
    delete from storage.objects o where o.bucket_id = 'group-photos' and exists (
      select 1 from posts p, unnest(array[p.image_url, p.video_url] || coalesce(p.more_images, '{}')) u
       where p.id = any(ids) and u like 'gp:%' and substr(u, 4) = o.name and o.owner = p.user_id and o.name like p.group_id::text || '/%');
  exception when others then null; -- storage said no: still take the posts out of the app
  end;
  delete from posts where id = any(ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.owner_drop_posts(uuid[]) from public, anon, authenticated;

-- 3b. photo safety check: a blocked extra photo takes its post down too
create or replace function public.unlink_carousel() returns trigger
language plpgsql security definer set search_path = public as $$
declare ref text;
begin
  if new.verdict is distinct from 'blocked' or new.bucket not in ('photos', 'group-photos') then return new; end if;
  ref := case new.bucket when 'photos' then 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/' || new.name
                         else 'gp:' || new.name end;
  update public.posts set hidden = true where more_images is not null and ref = any(more_images);
  return new;
end $$;
revoke all on function public.unlink_carousel() from public, anon, authenticated;
do $$ begin
  drop trigger if exists unlink_carousel on public.media_checks;
  create trigger unlink_carousel after insert or update of verdict on public.media_checks for each row execute function public.unlink_carousel();
exception when undefined_table or undefined_column then raise notice 'photo check not set up; skipped that part'; end $$;

-- END OF 62
