-- For You feed (update 32).
-- Run after the update 22 setup in README.md (10, 20, 30, 21 and 22 all in), then:
--   psql -d t -f ../32_for_you_1.sql -f ../32_for_you_2.sql -f for_you_test.sql
-- people: 1 isaac, 2 mom (isaac's friend, in his family group), 3 troll (blocked by isaac), 4 neighbor,
-- 5 stranger, 6-9 old accounts, a1-a5 throwaway accounts made today
\set ON_ERROR_STOP off
insert into auth.users values ('11111111-1111-1111-1111-111111111111','isaac@x'),('22222222-2222-2222-2222-222222222222','mom@x'),('33333333-3333-3333-3333-333333333333','troll@x'),('44444444-4444-4444-4444-444444444444','neighbor@x'),('55555555-5555-5555-5555-555555555555','stranger@x'),
  ('66666666-6666-6666-6666-666666666666','old1@x'),('77777777-7777-7777-7777-777777777777','old2@x'),('88888888-8888-8888-8888-888888888888','old3@x'),('99999999-9999-9999-9999-999999999999','old4@x'),('bbbbbbbb-0000-0000-0000-000000000005','poster5@x'),('cccccccc-0000-0000-0000-000000000006','poster6@x'),
  ('a1000000-0000-0000-0000-000000000001','fake1@x'),('a2000000-0000-0000-0000-000000000002','fake2@x'),('a3000000-0000-0000-0000-000000000003','fake3@x'),('a4000000-0000-0000-0000-000000000004','fake4@x'),('a5000000-0000-0000-0000-000000000005','fake5@x') on conflict do nothing;
update public.profiles set handle = split_part(u.email, '@', 1) from auth.users u where u.id = profiles.id;
update public.profiles set created_at = now() - interval '60 days' where handle not like 'fake%';
\set isaac '11111111-1111-1111-1111-111111111111'
\set mom '22222222-2222-2222-2222-222222222222'
\set troll '33333333-3333-3333-3333-333333333333'
\set nb '44444444-4444-4444-4444-444444444444'
\set st '55555555-5555-5555-5555-555555555555'

set role authenticated;
set request.jwt.claim.sub = :'isaac';
select public.add_friend(:'mom');
select (public.create_group('Family')).id as gid \gset
select public.new_invite_code(:'gid') as code \gset
set request.jwt.claim.sub = :'mom';
select public.add_friend(:'isaac');
select (public.join_group(:'code')).name;
insert into public.posts (caption, friends_only) values ('Mom friends only', true);
insert into public.posts (caption, group_id) values ('Mom family only', :'gid');
insert into public.posts (caption) values ('Mom public');
set request.jwt.claim.sub = :'troll';
insert into public.posts (caption) values ('Troll public');
set request.jwt.claim.sub = :'nb';
insert into public.posts (caption) values ('Neighbor falls #waterfalls');
insert into public.posts (caption) values ('Neighbor stuffed #waterfalls #a1 #a2 #a3 #a4 #a5 #a6 #a7 #a8 #a9');
insert into public.posts (caption, tag) values ('Neighbor story', 'story');
insert into public.posts (caption, tag) values ('Neighbor report', 'R:closed');
set request.jwt.claim.sub = :'st';
insert into public.posts (caption) values ('Stranger plain');
insert into public.posts (caption) values ('Stranger 2');
insert into public.posts (caption) values ('Stranger 3');
insert into public.posts (caption) values ('Stranger hidden');
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000005';
insert into public.posts (caption) values ('Poster faked');
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000006';
insert into public.posts (caption) values ('Poster real');
reset role;
update public.posts set hidden = true where caption = 'Stranger hidden';
-- isaac liked waterfall posts last week
insert into public.posts (user_id, caption, created_at) values (:'nb', 'Old #waterfalls trip', now() - interval '8 days');
insert into public.likes (post_id, user_id) select id, :'isaac' from public.posts where caption = 'Old #waterfalls trip';
-- everything else is an hour old, so only the picking differs
update public.posts set created_at = now() - interval '1 hour' where caption not like 'Old%';
select id as faked from public.posts where caption = 'Poster faked' \gset
select id as realp from public.posts where caption = 'Poster real' \gset
select id as stuffed from public.posts where caption like 'Neighbor stuffed%' \gset
select id as falls from public.posts where caption = 'Neighbor falls #waterfalls' \gset
-- 5 throwaway accounts like one post; 4 real, older accounts like another
insert into public.likes (post_id, user_id) select :'faked', id from public.profiles where handle like 'fake%';
insert into public.likes (post_id, user_id) select :'realp', id from public.profiles where handle like 'old%';
set role authenticated;

create temp view fy as select f.*, p.caption from public.for_you() f join public.posts p on p.id = f.id;
grant select on fy to anon, authenticated;

set request.jwt.claim.sub = :'isaac';
select 'isaac sees mom friends-only + family post (want 2)', count(*) from fy where caption in ('Mom friends only', 'Mom family only');
select 'mom posts say friend (want friend)', min(why) from fy where caption = 'Mom public';
select 'no stories, reports, hidden or reposts (want 0)', count(*) from fy where caption in ('Neighbor story', 'Neighbor report', 'Stranger hidden');
select 'liked #waterfalls, so the new waterfall post is picked for that (want tag:waterfalls)', why from fy where id = :'falls';
select 'waterfall post above a plain stranger post (want t)', (select score from fy where id = :'falls') > (select score from fy where caption = 'Stranger plain');
select 'stuffed post (10 tags) counts its tag less (want t)', (select score from fy where id = :'falls') > (select score from fy where id = :'stuffed');
select '5 throwaway likes count less than 4 real ones (want t)', (select score from fy where id = :'realp') > (select score from fy where id = :'faked');
select 'throwaway likes add almost nothing (want t)', (select score from fy where id = :'faked') - (select score from fy where caption = 'Stranger plain') < 0.3;

set request.jwt.claim.sub = :'st';
select 'stranger never sees friends-only or family posts (want 0)', count(*) from fy where caption in ('Mom friends only', 'Mom family only');

-- blocks
set request.jwt.claim.sub = :'isaac';
select 'troll shows before the block (want 1)', count(*) from fy where caption = 'Troll public';
insert into public.blocks (blocked) values (:'troll');
select 'troll gone after the block (want 0)', count(*) from fy where caption = 'Troll public';
set request.jwt.claim.sub = :'troll';
select 'and isaac is gone for troll (want 0)', count(*) from fy f join public.posts p on p.id = f.id where p.user_id = :'isaac';

-- show me less
set request.jwt.claim.sub = :'isaac';
insert into public.feed_signals (post_id, kind) values (:'stuffed', 'less');
select 'hidden with show-less (want 0)', count(*) from fy where id = :'stuffed';
insert into public.feed_signals (post_id, kind) values (:'falls', 'watched');
set request.jwt.claim.sub = :'nb';
select 'nobody else can read isaac''s signals (want 0)', count(*) from public.feed_signals where user_id = :'isaac';
insert into public.feed_signals (user_id, post_id, kind) values (:'isaac', :'falls', 'less');  -- error: not you
delete from public.feed_signals where user_id = :'isaac';
reset role;
select 'isaac''s signals untouched (want 2)', count(*) from public.feed_signals where user_id = :'isaac';
set role authenticated;
set request.jwt.claim.sub = :'st';
insert into public.feed_signals (post_id, kind) select id, 'less' from public.posts where caption = 'Mom friends only';  -- error: can't see it
select 'no signal on a post you can''t see (want 0)', count(*) from public.feed_signals where user_id = :'st';

-- signed out
set role anon;
set request.jwt.claim.sub = '';
select 'signed out works, public only (want t, 0)', count(*) > 0, count(*) filter (where caption in ('Mom friends only', 'Mom family only')) from fy;

-- daily limit
reset role;
insert into public.posts (user_id, caption) select :'nb', 'bulk ' || g from generate_series(1, 310) g;
set role authenticated;
set request.jwt.claim.sub = :'mom';
insert into public.feed_signals (post_id, kind) select id, 'watched' from public.posts where caption like 'bulk %';
select 'at most 300 signals a day (want 300)', count(*) from public.feed_signals where user_id = :'mom';
select 'limit of 500 asked gives at most 100 (want t)', count(*) <= 100 from public.for_you(null, null, 500);
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
select 'neighbor posted 310 times, still at most 3 of the top 10 (want t)', (select count(*) from (select id from public.for_you() order by score desc limit 10) z join public.posts p on p.id = z.id where p.user_id = :'nb') <= 3;
set role anon;
set request.jwt.claim.sub = '';
select 'brand-new person who picked #waterfalls sees the waterfall post picked for that (want tag:waterfalls)', why from public.for_you(null, null, 100, array['Waterfalls', 'bad tag!']) where id = :'falls';
select 'odd picks are ignored, not an error (want t)', count(*) > 0 from public.for_you(null, null, 10, array['<script>', '', null]);
