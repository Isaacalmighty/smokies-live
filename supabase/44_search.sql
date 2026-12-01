-- Update 44: one search for everything (people, posts, hashtags).
-- Places, events, businesses, deals and news are searched on the phone from what the app
-- already has, so this file only adds the parts that live in the database.
--
-- Privacy: search_everything runs AS THE PERSON SEARCHING (security invoker), so every row
-- goes through the same rules as the feed: family group posts only for members, friends-only
-- posts only for friends, nothing from or to blocked people, nothing from banned accounts,
-- no taken-down posts. It can never show something you couldn't already open.
-- Safe to run more than once. Needs updates 10, 20 and 22 first (friends, block, hashtags).

-- 1. fast "contains these letters" lookups, so search stays quick as the app grows
do $$
declare s text;
begin
  begin
    create extension if not exists pg_trgm with schema extensions;
  exception when others then
    create extension if not exists pg_trgm;
  end;
  select n.nspname into s from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm';
  execute format('create index if not exists posts_search_trgm on public.posts using gin ((lower(coalesce(caption, '''') || '' '' || coalesce(place_name, ''''))) %I.gin_trgm_ops)', s);
  execute format('create index if not exists profiles_search_trgm on public.profiles using gin ((lower(coalesce(name, '''') || '' '' || coalesce(handle, ''''))) %I.gin_trgm_ops)', s);
end $$;
create index if not exists posts_hashtags_gin on public.posts using gin (hashtags);

-- 2. is this hashtag turned off by a moderator? (the list itself stays private)
create or replace function public.tag_is_hidden(t text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if to_regclass('public.hidden_hashtags') is null then return false; end if;
  return exists (select 1 from public.hidden_hashtags where tag = lower(t));
end $$;
revoke all on function public.tag_is_hidden(text) from public;
grant execute on function public.tag_is_hidden(text) to anon, authenticated;

-- 3. the search. q = what was typed. lim = how many of each kind (1 to 40).
--    kind = 'people', 'posts' or 'tags' to get more of just one kind ("See all").
create or replace function public.search_everything(q text, lim int default 6, kind text default null)
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  n int := least(greatest(coalesce(lim, 6), 1), 40);
  clean text;
  words text[];
  pats text[];
  joined text;
  tw text;
  ppl jsonb := '[]'; pst jsonb := '[]'; tgs jsonb := '[]';
begin
  -- letters, numbers and spaces only (no wildcards sneak in), at most 5 words of 80 letters
  clean := lower(left(btrim(coalesce(q, '')), 80));
  clean := regexp_replace(clean, '[^[:alnum:][:space:]''-]+', ' ', 'g');
  clean := replace(replace(clean, '''', ''), '-', ' ');
  words := array(select w from regexp_split_to_table(clean, '\s+') w where w <> '' limit 5);
  joined := array_to_string(words, '');
  if coalesce(array_length(words, 1), 0) = 0 or char_length(joined) < 2 then
    return jsonb_build_object('people', ppl, 'posts', pst, 'tags', tgs);
  end if;
  pats := array(select '%' || w || '%' from unnest(words) w);
  tw := left(joined, 30);

  -- people: every word somewhere in their name or username ("isaac harker" finds isaacharker2)
  if kind is null or kind = 'people' then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into ppl from (
      select pr.id, pr.handle, pr.name, pr.avatar_url, left(pr.bio, 90) as bio
      from public.profiles pr
      where lower(coalesce(pr.name, '') || ' ' || coalesce(pr.handle, '')) like all (pats)
         or replace(lower(coalesce(pr.name, '') || coalesce(pr.handle, '')), ' ', '') like '%' || joined || '%'
      order by (replace(lower(coalesce(pr.name, '') || coalesce(pr.handle, '')), ' ', '') like joined || '%') desc,
               (pr.id = auth.uid()),
               lower(coalesce(pr.name, pr.handle))
      limit n) x;
  end if;

  -- posts: the words in the caption or place, or as a hashtag. Newest first.
  -- Stories (24 hours) and plain reposts are left out; they are copies or gone soon.
  if kind is null or kind = 'posts' then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into pst from (
      select p.id, left(p.caption, 200) as caption, p.image_url, (p.video_url is not null) as video,
             p.place_name, p.tag, p.created_at, p.group_id, p.friends_only, p.lng, p.lat,
             pr.id as user_id, pr.handle, pr.name, pr.avatar_url,
             g.name as group_name, g.emoji as group_emoji
      from public.posts p
      join public.profiles pr on pr.id = p.user_id
      left join public.groups g on g.id = p.group_id
      where not p.hidden
        and coalesce(p.tag, '') !~ '^story'
        and not (p.repost_of is not null and p.caption is null)
        and (lower(coalesce(p.caption, '') || ' ' || coalesce(p.place_name, '')) like all (pats)
             or p.hashtags && words or tw = any (p.hashtags))
      order by p.created_at desc
      limit n) x;
  end if;

  -- hashtags that start with what was typed, counted only from posts you can see
  if kind is null or kind = 'tags' then
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into tgs from (
      select h as tag, count(*)::int as posts, max(p.created_at) as last
      from public.posts p, unnest(p.hashtags) h
      where not p.hidden and coalesce(p.tag, '') !~ '^story'
        and h like tw || '%'
        and not public.tag_is_hidden(h)
      group by h
      order by (h = tw) desc, count(*) desc, max(p.created_at) desc
      limit n) x;
  end if;

  return jsonb_build_object('people', ppl, 'posts', pst, 'tags', tgs);
end $$;
revoke all on function public.search_everything(text, int, text) from public;
grant execute on function public.search_everything(text, int, text) to anon, authenticated;
