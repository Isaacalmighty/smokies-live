-- Smokies Live update 30, part 3 of 3: spam limits.
-- Run parts 1 and 2 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- What it fixes:
--  * No limits on posting: one person (or a script) could flood the feed and map with thousands of
--    posts or comments. Now: 30 posts an hour, 30 comments in 10 minutes, 40 new conversations a day.
--    Real people never come close.
--  * 3 brand-new throwaway accounts could hide anyone's post by reporting it. Now only accounts that
--    are at least 2 days old count toward the 3 reports that hide a post or comment. (Every report
--    still reaches the moderator.)
--  * Business pages: pictures must be the owner's own uploads, and changing the website of an
--    approved page sends it back for approval (so an approved page can't swap in a scam link).

------------------------------------------------------------------------------------------------
-- 1. POSTS, COMMENTS AND NEW CONVERSATIONS
------------------------------------------------------------------------------------------------
create or replace function public.post_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('role', true), 'none') in ('anon', 'authenticated')
     and (select count(*) from public.posts where user_id = new.user_id and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'That is a lot of posts for one hour. Take a break and try again soon.';
  end if;
  return new;
end $$;
drop trigger if exists ad_post_limit on public.posts;
create trigger ad_post_limit before insert on public.posts for each row execute function public.post_limit();

create or replace function public.comment_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('role', true), 'none') in ('anon', 'authenticated')
     and (select count(*) from public.comments where user_id = new.user_id and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Slow down a little. Try again in a few minutes.';
  end if;
  return new;
end $$;
drop trigger if exists ad_comment_limit on public.comments;
create trigger ad_comment_limit before insert on public.comments for each row execute function public.comment_limit();

-- new conversations are opened by start_dm(); count the ones this person opened today
alter table public.dm_threads add column if not exists started_by uuid;
create or replace function public.dm_thread_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.started_by := auth.uid();
  if auth.uid() is not null and (select count(*) from public.dm_threads where started_by = auth.uid() and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That is a lot of new conversations for one day. Try again tomorrow.';
  end if;
  new.created_at := now();
  return new;
end $$;
drop trigger if exists ad_dm_thread_limit on public.dm_threads;
create trigger ad_dm_thread_limit before insert on public.dm_threads for each row execute function public.dm_thread_limit();

------------------------------------------------------------------------------------------------
-- 2. AUTO-HIDE NEEDS 3 REPORTS FROM ACCOUNTS AT LEAST 2 DAYS OLD
------------------------------------------------------------------------------------------------
create or replace function public.auto_hide_reported() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'post' and (select count(distinct r.user_id) from public.reports r join auth.users u on u.id = r.user_id
       where r.kind = 'post' and r.post_id = new.post_id and r.status = 'open' and u.created_at < now() - interval '2 days') >= 3 then
    update public.posts set hidden = true where id = new.post_id;
  elsif new.kind = 'comment' and (select count(distinct r.user_id) from public.reports r join auth.users u on u.id = r.user_id
       where r.kind = 'comment' and r.comment_id = new.comment_id and r.status = 'open' and u.created_at < now() - interval '2 days') >= 3 then
    update public.comments set hidden = true where id = new.comment_id;
  end if;
  return new;
end $$;

------------------------------------------------------------------------------------------------
-- 3. BUSINESS PAGES: pictures from the owner's own uploads; a changed website goes back for approval
------------------------------------------------------------------------------------------------
do $$ begin
  if to_regclass('public.businesses') is not null then
    execute $f$
      create or replace function public.business_photo_guard() returns trigger
      language plpgsql set search_path = public as $b$
      begin
        if current_user not in ('anon', 'authenticated') then return new; end if;
        if (tg_op = 'INSERT' or new.logo_url is distinct from old.logo_url or new.cover_url is distinct from old.cover_url)
           and not (public.own_photo(new.logo_url, new.owner::text) and public.own_photo(new.cover_url, new.owner::text)) then
          raise exception 'Pictures have to be added from the app';
        end if;
        if tg_op = 'UPDATE' and new.website is distinct from old.website and old.status = 'live' and not public.is_admin() then
          new.status := 'pending';
        end if;
        return new;
      end $b$;
      create or replace function public.deal_photo_guard() returns trigger
      language plpgsql set search_path = public as $b$
      begin
        if current_user in ('anon', 'authenticated') and (tg_op = 'INSERT' or new.image_url is distinct from old.image_url)
           and not public.own_photo(new.image_url, (select owner::text from public.businesses where id = new.business_id)) then
          raise exception 'Pictures have to be added from the app';
        end if;
        return new;
      end $b$;
    $f$;
    execute 'drop trigger if exists ab_business_photo_guard on public.businesses';
    execute 'create trigger ab_business_photo_guard before insert or update on public.businesses for each row execute function public.business_photo_guard()';
    execute 'drop trigger if exists ab_deal_photo_guard on public.deals';
    execute 'create trigger ab_deal_photo_guard before insert or update on public.deals for each row execute function public.deal_photo_guard()';
  end if;
end $$;


select 'All 3 parts are done. Thank you!' as done;
