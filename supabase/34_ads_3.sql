-- Smokies Live update 34, part 3 of 3: picking which sponsored posts each person sees.
-- Run parts 1 and 2 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
--
-- Targeting, the Instagram way but local:
--   * Near:      a business can reach people within about 5, 15 or 30 miles of it, or everyone.
--   * Who:       everyone, visitors only, or locals only (the Visiting / I live here choice in the app).
--   * Interests: up to 5 hashtags (#hiking, #food...). Matched against what the person picked under
--                "What are you into?" and hashtags of posts they liked. Nothing about the person
--                ever goes to the business.
-- Only live, approved ads from live business pages, from people the viewer hasn't blocked (and who
-- haven't blocked them), with the post still shared with everyone.

create or replace function public.serve_ads(near_lng double precision default null, near_lat double precision default null,
  mode text default null, picks text[] default '{}', lim int default 6)
returns table (id uuid, business_id uuid, biz_name text, biz_logo text, biz_kind text, biz_town text,
  biz_lng double precision, biz_lat double precision, biz_phone text, biz_website text, button text,
  post_id uuid, caption text, image_url text, video_url text, place_name text,
  deal_id uuid, deal_kind text, deal_title text, deal_details text, deal_image text, deal_ends timestamptz, why text)
language sql stable security definer set search_path = public as $$
with me as (select auth.uid() uid),
tastes as (
  select distinct lower(k) tag from unnest((coalesce(picks, '{}'))[1:12]) k where lower(k) ~ '^[a-z][a-z0-9_]{1,29}$'
  union
  select distinct lower(h) from (
    select jsonb_array_elements_text(coalesce(to_jsonb(p)->'hashtags', '[]'::jsonb)) h
    from public.likes l join public.posts p on p.id = l.post_id, me
    where l.user_id = me.uid and l.created_at > now() - interval '60 days'
    order by l.created_at desc limit 300) z
),
c as (
  select a.*, b.name bn, b.logo_url bl, b.kind bk, b.town bt, b.lng blng, b.lat blat, b.phone bp, b.website bw,
    case when near_lng is null or near_lat is null or b.lng is null then null
      else 111.2 * sqrt(power(b.lat - near_lat, 2) + power((b.lng - near_lng) * cos(radians(near_lat)), 2)) end km,
    (select t.tag from tastes t where t.tag = any (a.interests) limit 1) hit
  from public.ads a join public.businesses b on b.id = a.business_id, me
  where a.status = 'live' and now() between a.starts_at and a.ends_at
    and b.status = 'live' and not public.is_banned(a.owner)
    and not exists (select 1 from public.blocks k where (k.blocker = me.uid and k.blocked = a.owner) or (k.blocker = a.owner and k.blocked = me.uid))
    and (a.post_id is null or public.ad_post_ok(a.post_id, a.owner))
),
fit as (
  select c.* from c
  where (c.reach_km is null or (c.km is not null and c.km <= c.reach_km))
    and (c.audience = 'all' or (c.audience = 'local' and mode = 'local') or (c.audience = 'visitor' and mode in ('visitor', 'explorer')))
    and (cardinality(c.interests) = 0 or c.hit is not null)
),
paced as (  -- an ad that's already had lots of views today steps back a little, so each one gets its turn
  select f.*, (select count(*) from public.ad_marks m where m.ad_id = f.id and m.kind = 'view'
    and m.day = (now() at time zone 'America/New_York')::date) today from fit f
)
select p.id, p.business_id, p.bn, p.bl, p.bk, p.bt, p.blng, p.blat, p.bp, p.bw, p.button,
  p.post_id, po.caption, po.image_url, to_jsonb(po)->>'video_url', po.place_name,
  d.id, d.kind, d.title, d.details, d.image_url, d.ends_at,
  case when p.hit is not null then 'tag:' || p.hit when p.reach_km is not null then 'near'
       when p.audience <> 'all' then p.audience else 'all' end
from paced p
left join public.posts po on po.id = p.post_id
left join public.deals d on d.id = p.deal_id and d.ends_at > now()
where p.post_id is not null or d.id is not null
order by random() + (case when p.hit is not null then 1.5 else 0 end) + (case when p.reach_km is not null then 0.5 else 0 end) - least(1.0, p.today / 400.0) desc
limit least(greatest(coalesce(lim, 6), 1), 10);
$$;
revoke all on function public.serve_ads(double precision, double precision, text, text[], int) from public;
grant execute on function public.serve_ads(double precision, double precision, text, text[], int) to anon, authenticated;

select 'All done. Sponsored posts are on.' as result;
