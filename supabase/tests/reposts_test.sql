\set ON_ERROR_STOP off
-- Reposts, replies, hashtags, mentions and trending (update 22).
-- Run after the update 20 setup in README.md (with 10_friends.sql), then:
--   psql -d t -f ../22_reposts_1.sql -f ../22_reposts_2.sql -f ../22_reposts_3.sql -f reposts_test.sql
-- people: 1 isaac, 2 mom (isaac's friend, in his family group), 3 troll (blocked by isaac later), 4 neighbor, 5 stranger
insert into auth.users values ('11111111-1111-1111-1111-111111111111','isaac@x'),('22222222-2222-2222-2222-222222222222','mom@x'),('33333333-3333-3333-3333-333333333333','troll@x'),('44444444-4444-4444-4444-444444444444','neighbor@x'),('55555555-5555-5555-5555-555555555555','stranger@x') on conflict do nothing;
update public.profiles set handle = split_part(u.email, '@', 1) from auth.users u where u.id = profiles.id;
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
set request.jwt.claim.sub = :'isaac';
insert into public.posts (caption, tag) values ('Sunrise at #CadesCove with #Bears and #bears again, hi @mom and @nobody.', 'Wildlife');
insert into public.posts (caption, friends_only) values ('Friends only #secretspot @mom @stranger', true);
insert into public.posts (caption, group_id) values ('Family only #secretfamily @mom', :'gid');
reset role;
select id as pub from public.posts where caption like 'Sunrise%' \gset
select id as fo from public.posts where caption like 'Friends only%' \gset
select id as grp from public.posts where caption like 'Family only%' \gset
select 'hashtags (want {wildlife,cadescove,bears})', hashtags from public.posts where id = :'pub';
select 'mom mention notes (want 2: public + friends-only; none for the group post)', count(*) from public.notifications where user_id = :'mom' and kind = 'mention';
select 'stranger mention notes on a friends-only post (want 0)', count(*) from public.notifications where user_id = :'st' and kind = 'mention';
set role authenticated;

-- reposts
set request.jwt.claim.sub = :'nb';
insert into public.posts (repost_of) values (:'fo');                                  -- error: friends-only
insert into public.posts (repost_of) values (:'grp');                                 -- error: family group
insert into public.posts (repost_of, lng, lat, place_name, group_id) values (:'pub', -83, 35, 'Somewhere', null);
select 'repost keeps no photo or place (want t)', image_url is null and lng is null from public.posts where user_id = :'nb' and repost_of = :'pub';
insert into public.posts (repost_of) values (:'pub');                                 -- error: already reposted
insert into public.posts (repost_of, caption) values (:'pub', 'Worth the drive! #bears');
reset role; select id as nbrep from public.posts where user_id = :'nb' and repost_of is not null and caption is null \gset
set role authenticated;
set request.jwt.claim.sub = :'st';
insert into public.posts (repost_of) values (:'nbrep');                               -- reposting a repost = reposting the original
select 'stranger repost points at the original (want t)', repost_of = :'pub' from public.posts where user_id = :'st' and repost_of is not null;
select 'stranger sees the friends-only post (want 0)', count(*) from public.post_feed where id = :'fo';
select 'stranger finds #secretspot or #secretfamily (want 0)', count(*) from public.post_feed where hashtags && array['secretspot', 'secretfamily'];
update public.posts set repost_of = :'fo' where user_id = :'st' and repost_of is not null; -- error: can't repoint
select 'repost count on the original (want 3)', repost_count from public.post_feed where id = :'pub';
reset role;
select 'isaac repost notes (want 2 rows, or 1 row once update 21 folds a day's reposts; max n=2)', count(*), max(n) from public.notifications where user_id = :'isaac' and kind = 'repost';
set role authenticated;

-- blocks
set request.jwt.claim.sub = :'isaac';
insert into public.blocks (blocked) values (:'troll');
set request.jwt.claim.sub = :'troll';
insert into public.posts (repost_of) values (:'pub');                                 -- error: isaac blocked troll
insert into public.posts (caption) values ('hey @isaac look #bears');
reset role;
select 'isaac hears troll mention (want 0)', count(*) from public.notifications where user_id = :'isaac' and actor = :'troll';
set role authenticated;

-- replies
set request.jwt.claim.sub = :'mom';
insert into public.comments (post_id, body) values (:'pub', 'So pretty!');
reset role; select id as c1 from public.comments where body = 'So pretty!' \gset
set role authenticated;
set request.jwt.claim.sub = :'nb';
insert into public.comments (post_id, body, parent_id) values (:'pub', '@mom I agree', :'c1');
reset role; select id as c2 from public.comments where body = '@mom I agree' \gset
set role authenticated;
insert into public.comments (post_id, body, parent_id) values (:'pub', 'reply to the reply', :'c2');
select 'reply to a reply joins the thread (want t)', parent_id = :'c1' from public.comments where body = 'reply to the reply';
insert into public.comments (post_id, body, parent_id) values (:'grp', 'sneaky', :'c1');   -- error: can't see / different post
reset role;
select 'mom reply notes (want 2), mention notes for that reply (want 2: no extra one for the reply)', (select count(*) from public.notifications where user_id = :'mom' and kind = 'reply'), (select count(*) from public.notifications where user_id = :'mom' and kind = 'mention');
set role authenticated;

-- mention flood: only the first 5 names notify
reset role;
insert into auth.users select (g || '0000000-0000-0000-0000-000000000000')::uuid, 'p' || g || '@x' from generate_series(1, 7) g on conflict do nothing;
update public.profiles set handle = split_part(u.email, '@', 1) from auth.users u where u.id = profiles.id;
set role authenticated;
set request.jwt.claim.sub = :'st';
insert into public.posts (caption) values ('@p1 @p2 @p3 @p4 @p5 @p6 @p7 free stuff');
reset role;
select 'flood mention notes (want 5)', count(*) from public.notifications where actor = :'st' and kind = 'mention';
set role authenticated;
select count(*) from public.mention_targets('@mom', :'grp', :'st');                     -- error: not callable from the app

-- trending
set request.jwt.claim.sub = :'mom';
insert into public.posts (caption, group_id) values ('#secretfamily dinner', :'gid');
set request.jwt.claim.sub = :'nb';
insert into public.posts (caption) values ('#spam1'), ('#spam1'), ('#spam1'), ('#spam1');
set request.jwt.claim.sub = :'st';
select 'stranger trending (want bears with 3 people; no secretfamily, no spam1)', string_agg(tag || ':' || people, ', ') from public.trending_tags(24);
set request.jwt.claim.sub = :'isaac';
select 'isaac trending (troll blocked: bears with 2 people)', string_agg(tag || ':' || people, ', ') from public.trending_tags(24);
select 'trending posts include the sunrise post (want t)', bool_or(id = :'pub') from public.trending_posts(48);
select public.mod_hide_tag('bears');                                                  -- error: not a moderator
insert into public.hidden_hashtags (tag) values ('x');                                -- error: no app access

-- the author makes the post friends-only: plain reposts go, the quote stays but can't show the post
update public.posts set friends_only = true where id = :'pub';
reset role;
select 'plain reposts left (want 0), quotes left (want 1)', count(*) filter (where caption is null), count(*) filter (where caption is not null) from public.posts where repost_of = :'pub';
set role authenticated;
set request.jwt.claim.sub = :'nb';
select 'neighbor can read the original now (want 0)', count(*) from public.post_feed where id = :'pub';
reset role;
