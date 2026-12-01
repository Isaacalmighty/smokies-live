-- Sponsored posts (update 34). Run after the update 32 setup in README.md, then:
--   psql -d t -f ../34_ads_1.sql -f ../34_ads_2.sql -f ../34_ads_3.sql -f ads_test.sql
-- people: a admin, b owner (Joe's Diner in Sevierville), c viewer, e another business owner
\set ON_ERROR_STOP on
insert into auth.users values ('aaaaaaaa-0000-0000-0000-00000000000a', 'admin@x'), ('bbbbbbbb-0000-0000-0000-00000000000b', 'owner@x'), ('cccccccc-0000-0000-0000-00000000000c', 'viewer@x'), ('eeeeeeee-0000-0000-0000-00000000000e', 'other@x') on conflict do nothing;
update public.profiles set handle = split_part(u.email, '@', 1) from auth.users u where u.id = profiles.id;
insert into public.moderators (user_id) values ('aaaaaaaa-0000-0000-0000-00000000000a') on conflict do nothing;

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid, false); execute 'set role ' || case when uid = '' then 'anon' else 'authenticated' end; end $$;
create or replace function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
-- Sevierville is about (-83.56, 35.87); Dandridge about (-83.41, 36.02), ~21 km away; Knoxville (-83.92, 35.96) ~34 km
create or replace function pg_temp.n(lng float8, lat float8, mode text, picks text[]) returns int language sql as
  $$ select count(*)::int from public.serve_ads(lng, lat, mode, picks, 10) $$;

-- the owner makes a page and some posts
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.businesses (name, kind, town, lng, lat) values ('Joe''s Diner', 'food', 'Sevierville', -83.56, 35.87);
insert into public.posts (caption) values ('Biscuits are hot #food');
insert into public.posts (caption, friends_only) values ('Friends only', true);
select (public.create_group('Joe family')).id as gid \gset
insert into public.posts (caption, group_id) values ('Family only', :'gid');
select id as pub from public.posts where caption like 'Biscuits%' \gset
select id as fo from public.posts where caption = 'Friends only' \gset
select id as fam from public.posts where caption = 'Family only' \gset
select id as biz from public.businesses \gset
do $$ begin insert into public.ads (business_id, post_id) select id, (select id from public.posts where caption like 'Biscuits%') from public.businesses; raise exception 'FAILED: pending page boosted'; exception when raise_exception then raise notice 'ok: a page waiting for approval cannot boost'; end $$;

reset role; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.review_business(:'biz', 'live');

reset role; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.ads (business_id, post_id, button, plan) values (:'biz', :'pub', 'directions', '7d');
select id as ad1 from public.ads \gset
select pg_temp.ok((select status = 'pending' and price_cents = 1000 and starts_at is null from public.ads where id = :'ad1'), 'new ad waits for approval, $10 for a week');
do $$ begin update public.ads set status = 'live'; raise exception 'FAILED: owner went live'; exception when insufficient_privilege then raise notice 'ok: owner cannot approve own ad'; end $$;
do $$ begin perform public.review_ad((select id from public.ads limit 1), 'live'); raise exception 'FAILED'; exception when raise_exception then raise notice 'ok: owner cannot call review_ad'; end $$;
do $$ begin perform public.mark_ad_paid((select id from public.ads limit 1), true); raise exception 'FAILED'; exception when raise_exception then raise notice 'ok: owner cannot mark own ad paid'; end $$;
do $$ begin insert into public.ads (business_id, post_id) values ((select id from public.businesses limit 1), (select id from public.posts where caption = 'Friends only')); raise exception 'FAILED: friends-only boosted'; exception when raise_exception then raise notice 'ok: friends-only post cannot be boosted'; end $$;
do $$ begin insert into public.ads (business_id, post_id) values ((select id from public.businesses limit 1), (select id from public.posts where caption = 'Family only')); raise exception 'FAILED: family post boosted'; exception when raise_exception then raise notice 'ok: family group post cannot be boosted'; end $$;

-- someone else can't boost Joe's page or Joe's post
reset role; select pg_temp.as_user('eeeeeeee-0000-0000-0000-00000000000e');
insert into public.posts (caption) values ('Other post');
do $$ begin insert into public.ads (business_id, post_id) values ((select id from public.businesses limit 1), (select id from public.posts where caption = 'Other post')); raise exception 'FAILED: boosted for someone else'; exception when raise_exception then raise notice 'ok: cannot boost for someone else''s business'; end $$;
select pg_temp.ok((select count(*) = 0 from public.ads), 'other people cannot see Joe''s ads');

-- not shown before approval
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.n(-83.56, 35.87, 'local', '{}') = 0, 'waiting ad is not shown');
select pg_temp.ok((select count(*) = 0 from public.ads), 'viewer cannot read the ads table');

reset role; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.review_ad(:'ad1', 'live');
select pg_temp.ok((select status = 'live' and ends_at between now() + interval '6.9 days' and now() + interval '7.1 days' from public.ads where id = :'ad1'), 'approved: runs for 7 days from now');

reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 1, 'viewer sees the approved ad');
select pg_temp.ok((select caption = 'Biscuits are hot #food' and biz_name = 'Joe''s Diner' and button = 'directions' and why = 'all' from public.serve_ads(null, null, null, '{}', 6)), 'ad carries the post, business and button');
reset role; select pg_temp.as_user('');
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 1, 'signed-out visitors see it too');

-- targeting
reset role;
update public.ads set reach_km = 8 where id = :'ad1';
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.n(-83.92, 35.96, 'local', '{}') = 0, 'within 5 miles: not shown in Knoxville');
select pg_temp.ok(pg_temp.n(null, null, 'local', '{}') = 0, 'within 5 miles: not shown when we don''t know where you are');
select pg_temp.ok(pg_temp.n(-83.55, 35.88, 'local', '{}') = 1, 'within 5 miles: shown in Sevierville');
reset role;
update public.ads set reach_km = 24, audience = 'local' where id = :'ad1';
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.n(-83.41, 36.02, 'local', '{}') = 1, 'within 15 miles: Dandridge local sees it');
select pg_temp.ok(pg_temp.n(-83.41, 36.02, 'visitor', '{}') = 0, 'locals only: a visitor does not');
reset role;
update public.ads set reach_km = null, audience = 'all', interests = '{hiking}' where id = :'ad1';
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 0, '#hiking ad: not shown to someone with no hiking interest');
select pg_temp.ok((select why = 'tag:hiking' from public.serve_ads(null, null, null, '{Hiking}', 6)), '#hiking ad: shown to someone who picked hiking');
-- liking a #hiking post counts as an interest too
reset role; select pg_temp.as_user('eeeeeeee-0000-0000-0000-00000000000e');
insert into public.posts (caption) values ('Up Alum Cave #hiking');
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
insert into public.likes (post_id) select id from public.posts where caption like 'Up Alum%';
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 1, '#hiking ad: shown after liking a #hiking post');
reset role;
update public.ads set interests = '{}' where id = :'ad1';

-- views and taps
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select public.ad_seen(array[:'ad1']::uuid[], 'view'); select public.ad_seen(array[:'ad1']::uuid[], 'view'); select public.ad_seen(array[:'ad1']::uuid[], 'tap');
reset role; select pg_temp.as_user('');
select public.ad_seen(array[:'ad1']::uuid[], 'view', 'phone-1234abcd');
select public.ad_seen(array[:'ad1']::uuid[], 'view', 'x');
select public.ad_seen(array[:'ad1']::uuid[], 'view', null);
reset role; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select public.ad_seen(array[:'ad1']::uuid[], 'view');
select pg_temp.ok((select (r->>'views')::int = 2 and (r->>'taps')::int = 1 and (r->>'people')::int = 2 and jsonb_array_length(r->'days') = 1 from public.ad_results(:'ad1') r), 'results: 2 views (once a day each, owner not counted, bad phone ids ignored), 1 tap');
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
do $$ begin perform public.ad_results((select id from public.ads limit 1)); raise exception 'FAILED'; exception when raise_exception then raise notice 'ok: viewer cannot read someone''s results'; end $$;
do $$ declare n int; begin select count(*) into n from public.ad_marks; raise exception 'FAILED: read marks'; exception when insufficient_privilege then raise notice 'ok: nobody can read who saw an ad'; end $$;

-- making the post private stops the ad at once
reset role; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
update public.posts set friends_only = true where id = :'pub';
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 0, 'post made friends-only: ad stops showing');
reset role; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
update public.posts set friends_only = false where id = :'pub';

-- a block hides ads both ways
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
insert into public.blocks (blocked) values ('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 0, 'blocked business owner: no ads from them');
delete from public.blocks;
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 1, 'unblocked: ad back');

-- deal ads, and 5 at a time
reset role; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.deals (business_id, title, ends_at) values (:'biz', 'Half-price pie', now() + interval '2 days');
insert into public.ads (business_id, deal_id, button, plan) select :'biz', id, 'deal', '3d' from public.deals;
select pg_temp.ok((select price_cents = 500 from public.ads where deal_id is not null), 'deal boosted: $5 for 3 days');
insert into public.ads (business_id, post_id) select :'biz', :'pub' from generate_series(1, 3);
do $$ begin insert into public.ads (business_id, post_id) select (select id from public.businesses limit 1), (select id from public.posts where caption like 'Biscuits%'); raise exception 'FAILED: 6th ad'; exception when raise_exception then raise notice 'ok: 6th ad at once refused'; end $$;
delete from public.ads where status = 'pending' and deal_id is null;
select pg_temp.ok((select count(*) = 2 from public.ads), 'owner can remove waiting ads, not running ones');

-- stopping
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
do $$ begin perform public.stop_ad((select id from public.serve_ads() limit 1)); raise exception 'FAILED'; exception when raise_exception then raise notice 'ok: a stranger cannot stop someone''s ad'; end $$;
reset role; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select public.stop_ad(:'ad1');
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(pg_temp.n(null, null, null, '{}') = 0, 'stopped ad no longer shows');
reset role;
\echo ALL AD TESTS PASSED
