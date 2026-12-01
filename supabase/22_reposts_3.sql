-- Smokies Live update 22, part 3 of 3: "Trending in the Smokies".
-- Run parts 1 and 2 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- How it stays safe:
--  * Only posts shared with Everyone count. Family group and friends-only posts never do, so a
--    private hashtag can't show up in the trending list.
--  * A hashtag trends by how many different people use it, not how many posts, so one person
--    (or one spammer with 50 posts) can't push a tag up. It needs at least 2 people.
--  * Popular posts count likes, comments and reposts from different people, never the author's own.
--  * Blocked and banned people's posts don't count for you.
--  * Moderators can take a hashtag off the trending list (Hide from trending).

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

create table if not exists public.hidden_hashtags (
  tag text primary key,
  hidden_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);
alter table public.hidden_hashtags enable row level security;
revoke all on public.hidden_hashtags from anon, authenticated;

-- top hashtags from the last day (or up to a week), with how many people used each
create or replace function public.trending_tags(hours int default 24) returns table (tag text, people int, posts int)
language sql stable security definer set search_path = public as $$
  select h, count(distinct p.user_id)::int, count(*)::int
  from public.posts p, unnest(p.hashtags) h
  where p.created_at > now() - make_interval(hours => least(greatest(coalesce(hours, 24), 1), 168))
    and p.group_id is null and not p.friends_only and not p.hidden and coalesce(p.tag, '') !~ '^story'
    and public.can_see_user(p.user_id) and not public.is_banned(p.user_id)
    and not exists (select 1 from public.hidden_hashtags x where x.tag = h)
  group by h
  having count(distinct p.user_id) >= 2
  order by count(distinct p.user_id) desc, count(*) desc, max(p.created_at) desc
  limit 10;
$$;
grant execute on function public.trending_tags(int) to anon, authenticated;

-- the most talked-about public posts from the last two days: ids only, the app then reads
-- them through the normal privacy rules
create or replace function public.trending_posts(hours int default 48) returns table (id uuid, score int)
language sql stable security definer set search_path = public as $$
  with recent as (
    select p.id, p.user_id from public.posts p
    where p.created_at > now() - make_interval(hours => least(greatest(coalesce(hours, 48), 1), 168))
      and p.group_id is null and not p.friends_only and not p.hidden and p.repost_of is null
      and coalesce(p.tag, '') !~ '^story'
      and public.can_see_user(p.user_id) and not public.is_banned(p.user_id))
  select id, s from (select r.id, (
      (select count(distinct l.user_id) from public.likes l where l.post_id = r.id and l.user_id <> r.user_id)
    + 2 * (select count(distinct c.user_id) from public.comments c where c.post_id = r.id and c.user_id <> r.user_id and not c.hidden)
    + 3 * (select count(distinct q.user_id) from public.posts q where q.repost_of = r.id and q.user_id <> r.user_id and not q.hidden)
    )::int s
  from recent r) z
  where s >= 2
  order by s desc, id
  limit 12;
$$;
grant execute on function public.trending_posts(int) to anon, authenticated;

-- moderators: take a hashtag off (or back on) the trending list
create or replace function public.mod_hide_tag(t text, hide boolean default true) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Only moderators can do this'; end if;
  t := lower(btrim(t, '# '));
  if hide then insert into public.hidden_hashtags (tag, hidden_by) values (t, auth.uid()) on conflict (tag) do nothing;
  else delete from public.hidden_hashtags where tag = t; end if;
  return t;
end $$;
revoke all on function public.mod_hide_tag(text, boolean) from public, anon;
grant execute on function public.mod_hide_tag(text, boolean) to authenticated;
