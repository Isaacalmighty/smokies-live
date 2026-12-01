-- Smokies Live update 32, part 2 of 2: the For You feed (the picking).
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- How a post is picked for you (each post from the last 3 weeks gets points):
--  * New posts get points that fade over a day or two.
--  * Your friends' posts, and people whose posts you often like or comment on.
--  * Hashtags you like, comment on, repost, watch or use yourself (#bears, #cadescove...),
--    plus the things you picked under "What are you into?".
--    "Show me less like this" works the other way.
--  * Near where you live.
--  * Liked, commented and reposted by lots of different people.
--
-- How it stays safe:
--  * It runs AS YOU, through the same privacy rules as everything else. Family group posts,
--    friends-only posts, hidden posts and blocked or banned people simply aren't there to pick.
--  * Popular counts different people, once each, never the author. Brand-new accounts count
--    for almost nothing and grow to full weight over a week, so a handful of throwaway accounts
--    can't push a post to everyone. Popularity can add at most a few points either way.
--  * Stuffing a post with hashtags doesn't help: a post with lots of tags counts each one less.
--  * No more than a couple of posts in a row from one person.
--  * Weather warnings and "happening now" reports are not ranked here: the app always keeps them
--    at the very top, so they're never buried.
--  * It only reads, and looks at no more than 400 recent posts, so it's quick on the free plan.

drop function if exists public.for_you(double precision, double precision, int);
create or replace function public.for_you(near_lng double precision default null, near_lat double precision default null, lim int default 60, picks text[] default '{}')
returns table (id uuid, score real, why text)
language sql stable security invoker set search_path = public as $$
with me as (select auth.uid() as uid),
-- what you've been into in the last 60 days (your newest 400 actions)
acts as (
  select pid, w from (
    select l.post_id pid, 1.0::float8 w, l.created_at t from likes l, me where l.user_id = me.uid and l.created_at > now() - interval '60 days'
    union all select c.post_id, 2.0, c.created_at from comments c, me where c.user_id = me.uid and c.created_at > now() - interval '60 days'
    union all select p.repost_of, 3.0, p.created_at from posts p, me where p.user_id = me.uid and p.repost_of is not null and p.created_at > now() - interval '60 days'
    union all select p.id, 1.0, p.created_at from posts p, me where p.user_id = me.uid and p.repost_of is null and p.created_at > now() - interval '60 days'
    union all select s.post_id, case s.kind when 'watched' then 1.5 else -4.0 end, s.created_at from feed_signals s, me where s.user_id = me.uid and s.created_at > now() - interval '60 days'
  ) a order by t desc limit 400
),
tastes as (select tag, sum(w) w from (
    select h tag, a.w from acts a join posts p on p.id = a.pid cross join unnest(p.hashtags) h
    union all  -- the things you said you're into when you started (kept on your phone, at most 12)
    select lower(k), 2.0 from unnest((coalesce(picks, '{}'))[1:12]) k where lower(k) ~ '^[a-z][a-z0-9_]{1,29}$'
  ) z group by tag),
tnorm as (select tag, w / greatest(3.0, (select max(abs(w)) from tastes)) w from tastes),            -- -1 to 1
pals as (select p.user_id who, sum(a.w) w from acts a join posts p on p.id = a.pid, me where p.user_id <> me.uid group by 1),
hid as (select s.post_id from feed_signals s, me where s.user_id = me.uid and s.kind = 'less'),
cand as (
  select p.id, p.user_id, p.created_at, p.hashtags, p.lng, p.lat,
    extract(epoch from now() - p.created_at) / 3600.0 hrs
  from posts p
  where p.created_at > now() - interval '21 days' and p.repost_of is null and not p.hidden
    and coalesce(p.tag, '') !~ '^(story|R:)'
    and not exists (select 1 from hid where hid.post_id = p.id)
  order by p.created_at desc limit 400
),
-- popular: different people, once each (a repost beats a comment beats a like), never the author,
-- each weighted by how long their account has existed (0 when brand new, full after 7 days)
eng as (
  select c.id,
    coalesce(sum(x.w * least(1.0, coalesce(extract(epoch from now() - pr.created_at) / 604800.0, 0))), 0) e,
    coalesce(bool_or(x.w = 3 and public.are_friends((select uid from me), x.u)), false) frp,
    coalesce(bool_or(x.u = (select uid from me)), false) seen
  from cand c
  left join lateral (
    select y.u, max(y.w) w from (
      select l.user_id u, 1.0::float8 w from likes l where l.post_id = c.id
      union all select cm.user_id, 2.0 from comments cm where cm.post_id = c.id and not cm.hidden
      union all select r.user_id, 3.0 from posts r where r.repost_of = c.id and not r.hidden
    ) y where y.u <> c.user_id group by y.u
  ) x on true
  left join profiles pr on pr.id = x.u
  group by c.id
),
parts as (
  select c.id, c.user_id, c.hrs,
    c.user_id = me.uid mine,
    public.are_friends(me.uid, c.user_id) fr,
    case when coalesce(pl.w, 0) < 0 then greatest(-3.0, pl.w / 2) else least(2.0, ln(1 + coalesce(pl.w, 0))) end pal,  -- (least() skips blanks, so no blanks here)
    3.0 * (coalesce(t.best, 0) + coalesce(t.worst, 0)) * least(1.0, 4.0 / greatest(cardinality(c.hashtags), 1)) taste,
    t.btag,
    least(3.0, 0.9 * ln(1 + e.e)) pop,
    case when near_lng is null or near_lat is null or c.lng is null then 0
      else greatest(0, 1 - 111.2 * sqrt(power(c.lat - near_lat, 2) + power((c.lng - near_lng) * cos(radians(near_lat)), 2)) / 25.0) end near,
    e.frp, e.seen
  from cand c cross join me
  join eng e on e.id = c.id
  left join pals pl on pl.who = c.user_id
  left join lateral (
    select max(n.w) filter (where n.w > 0) best, min(n.w) filter (where n.w < 0) worst,
      (array_agg(n.tag order by n.w desc) filter (where n.w > 0))[1] btag
    from tnorm n where n.tag = any (c.hashtags)
  ) t on true
),
scored as (
  select p.*,
    3.0 * exp(-p.hrs / 36.0)                                                        -- new
    + (2.5 * p.fr::int + p.pal + p.taste + p.pop + p.near + 1.5 * p.frp::int) / (1 + p.hrs / 48.0)  -- fades over days
    + case when p.mine and p.hrs < 3 then 4 when p.mine then -1 else 0 end           -- your own post shows up once, then steps back
    - case when p.seen then 1.5 else 0 end                                           -- you already liked or commented on it
    as s0
  from parts p
),
spread as (  -- one person's 2nd post counts 70%, 3rd 49%..., so nobody fills your feed
  select s.*, s0 * power(0.7, row_number() over (partition by s.user_id order by s0 desc) - 1) s1 from scored s
)
select id, round(s1::numeric, 3)::real,
  case when mine then 'mine'
       when frp then 'friend_rp'
       when fr then 'friend'
       when taste > 0.3 and taste >= greatest(pop, pal, near) then 'tag:' || btag
       when pal > 0.5 and pal >= greatest(pop, near) then 'pal'
       when near > 0.3 and near >= pop then 'near'
       when pop >= 1 then 'popular'
       else 'new' end
from spread
order by s1 desc, id
limit least(greatest(coalesce(lim, 60), 1), 100);
$$;
revoke all on function public.for_you(double precision, double precision, int, text[]) from public;
grant execute on function public.for_you(double precision, double precision, int, text[]) to anon, authenticated;

select 'All done. The For You feed is on.' as result;
