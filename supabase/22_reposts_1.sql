-- Smokies Live update 22, part 1 of 3: reposts and hashtags.
-- Run after update 20 (report and block, all 4 parts) and update 10 (friends).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- How it stays safe:
--  * Only posts shared with Everyone can be reposted. Family group posts, friends-only posts,
--    stories, hidden posts and posts by someone who blocked you are refused by the database.
--  * A repost copies nothing. It only points at the original, and the original is always read
--    through the normal privacy rules, so if the author deletes it, hides it or makes it
--    friends-only later, the repost shows "no longer available" instead of the content.
--  * One plain repost per person per post, at most 30 reposts an hour.
--  * Hashtags are worked out by the database from the words, not sent by the phone.

do $$ begin
  if to_regprocedure('public.can_see_user(uuid)') is null or to_regprocedure('public.are_friends(uuid,uuid)') is null then
    raise exception 'Run update 10 (friends) and update 20 (report and block, parts 1 to 4) first, then this.';
  end if;
end $$;

alter table public.posts add column if not exists repost_of uuid references public.posts on delete cascade;
alter table public.posts add column if not exists hashtags text[] not null default '{}';
create index if not exists posts_repost_idx on public.posts (repost_of, created_at desc) where repost_of is not null;
create index if not exists posts_hashtags_idx on public.posts using gin (hashtags);
create unique index if not exists posts_one_repost on public.posts (user_id, repost_of) where repost_of is not null and caption is null;

-- "#Cades_Cove sunrise #bears" -> {cades_cove, bears}; the post's category (Wildlife, Trail...) counts too.
-- Letters, numbers and _ only, 2 to 30 long, starting with a letter, at most 10 per post.
create or replace function public.find_hashtags(body text, cat text) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array(
    select t from (
      select t, min(o) o from (
        select x.m[1] t, x.o from regexp_matches(lower(coalesce(body, '')), '(?:^|[^a-z0-9_&#])#([a-z][a-z0-9_]{1,29})', 'g') with ordinality as x(m, o)
        union all
        select lower(cat), 0 where lower(coalesce(cat, '')) ~ '^[a-z][a-z0-9_]{1,29}$' and lower(cat) <> 'story'
      ) a group by t
    ) b order by o limit 10), '{}');
$$;

create or replace function public.prep_post_x() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.posts;
begin
  new.hashtags := public.find_hashtags(new.caption, new.tag);
  if tg_op = 'UPDATE' then
    if new.repost_of is distinct from old.repost_of then raise exception 'A repost can''t be changed to point at another post'; end if;
    if new.repost_of is not null and new.group_id is not null then raise exception 'Reposts can''t go into a family group'; end if;
    return new;
  end if;
  if new.repost_of is null then return new; end if;

  -- reposting a repost means reposting the original
  select * into o from public.posts where id = new.repost_of;
  if found and o.repost_of is not null then new.repost_of := o.repost_of; select * into o from public.posts where id = new.repost_of; end if;
  if not found or o.group_id is not null or o.friends_only or o.hidden or o.repost_of is not null
     or coalesce(o.tag, '') ~ '^story' or not public.can_see_user(o.user_id) then
    raise exception 'Only posts shared with everyone can be reposted';
  end if;

  -- a repost is a pointer plus optional words: no photo, place, tags or group of its own
  new.caption := nullif(btrim(coalesce(new.caption, '')), '');
  if char_length(new.caption) > 280 then raise exception 'Keep your words to 280 letters'; end if;
  new.group_id := null; new.image_url := null; new.video_url := null; new.video_meta := null;
  new.lng := null; new.lat := null; new.place_name := null; new.tag := null; new.tagged := '{}';
  new.hashtags := public.find_hashtags(new.caption, null);

  if (select count(*) from public.posts where user_id = new.user_id and repost_of is not null and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Slow down a little: you can repost 30 times an hour';
  end if;
  return new;
end $$;
drop trigger if exists on_post_prep_x on public.posts;
create trigger on_post_prep_x before insert or update on public.posts for each row execute function public.prep_post_x();

-- the author makes a post private later: plain reposts of it go away (words people added stay,
-- and show "no longer available" in place of the post)
create or replace function public.drop_reposts_when_private() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.friends_only or new.group_id is not null) and not (old.friends_only or old.group_id is not null) then
    delete from public.posts where repost_of = new.id and caption is null;
  end if;
  return new;
end $$;
drop trigger if exists on_post_private_reposts on public.posts;
create trigger on_post_private_reposts after update of friends_only, group_id on public.posts for each row execute function public.drop_reposts_when_private();

-- notifications learn 'repost', 'mention' and 'reply' (added to whatever kinds other updates made)
do $$
declare def text; kinds text[];
begin
  select pg_get_constraintdef(oid) into def from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'public.notifications'::regclass;
  -- the saved rule reads either ARRAY['like'::text, ...] or '{like,comment,...}'::text[]: take every lowercase word but these two
  select coalesce(array_agg(distinct m[1]), '{}') into kinds from regexp_matches(coalesce(def, ''), '([a-z_]+)', 'g') as m where m[1] not in ('kind', 'text');
  kinds := array(select distinct unnest(kinds || array['like', 'comment', 'dm', 'group_post', 'group_join', 'tag', 'friend_request', 'friend_accept', 'group_msg', 'repost', 'mention', 'reply']));
  execute 'alter table public.notifications drop constraint if exists notifications_kind_check';
  execute format('alter table public.notifications add constraint notifications_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

-- "Sam reposted your post"; plain reposts fold into one line like likes do
create or replace function public.notify_repost() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid; nid bigint;
begin
  select user_id into owner from public.posts where id = new.repost_of;
  if owner is null or owner = new.user_id or public.blocked_between(owner, new.user_id) then return new; end if;
  if new.caption is null then
    select id into nid from public.notifications where user_id = owner and kind = 'repost' and post_id = new.repost_of and text is null and read_at is null limit 1;
    if nid is not null then
      update public.notifications set n = n + 1, actor = new.user_id, created_at = now() where id = nid;
      return new;
    end if;
  end if;
  insert into public.notifications (user_id, actor, kind, post_id, text) values (owner, new.user_id, 'repost', new.repost_of, left(new.caption, 140));
  return new;
end $$;
drop trigger if exists on_repost_notify on public.posts;
create trigger on_repost_notify after insert on public.posts for each row when (new.repost_of is not null) execute function public.notify_repost();

-- the feed view gets the new columns and a repost count (it still reads through the privacy rules)
drop view if exists public.post_feed;
create view public.post_feed with (security_invoker = on) as
  select p.*, pr.handle, pr.name, pr.avatar_url,
    (select count(*) from public.likes l where l.post_id = p.id)::int as like_count,
    (select count(*) from public.comments c where c.post_id = p.id)::int as comment_count,
    (select count(*) from public.posts r where r.repost_of = p.id)::int as repost_count
  from public.posts p join public.profiles pr on pr.id = p.user_id;
grant select on public.post_feed to anon, authenticated;

-- posts written before today get their hashtags too
update public.posts set hashtags = public.find_hashtags(caption, tag) where hashtags = '{}' and (caption like '%#%' or tag is not null);
