-- Local events for one family group only (no new SQL: posts with a group_id are members-only already).
-- Run after supabase_stub.sql + cron_net_stub.sql + setup.sql + ALL_UPDATES.sql + 10_friends.sql
-- (+ 20_report_block_1..4 and 47_public_groups_1..3 to check those rules don't open it up).
\set ON_ERROR_STOP off
insert into auth.users values ('e1111111-1111-1111-1111-111111111111','isaac@x'),('e2222222-2222-2222-2222-222222222222','mom@x'),('e3333333-3333-3333-3333-333333333333','stranger@x'),('e4444444-4444-4444-4444-444444444444','pal@x') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = 'e1111111-1111-1111-1111-111111111111';
select id as gid from public.create_group('Harker family') \gset
reset role; insert into public.group_members (group_id, user_id) values (:'gid', 'e2222222-2222-2222-2222-222222222222');
-- Isaac and pal are friends, but pal is not in the family group
do $$ begin if to_regclass('public.friendships') is not null then
  insert into public.friendships (a, b) values ('e1111111-1111-1111-1111-111111111111', 'e4444444-4444-4444-4444-444444444444') on conflict do nothing; end if;
exception when others then null; end $$;
set role authenticated; set request.jwt.claim.sub = 'e1111111-1111-1111-1111-111111111111';
insert into public.posts (user_id, caption, tag, group_id, lng, lat, place_name) values ('e1111111-1111-1111-1111-111111111111', 'Family cookout at the pavilion', 'E:community@1220', :'gid', -83.56, 35.86, 'Sevierville');
insert into public.posts (user_id, caption, tag, lng, lat, place_name) values ('e1111111-1111-1111-1111-111111111111', 'Christmas parade', 'E:community@1206', -83.56, 35.86, 'Sevierville');
\echo stranger cannot post an event into the family group (expect error):
set request.jwt.claim.sub = 'e3333333-3333-3333-3333-333333333333';
insert into public.posts (user_id, caption, tag, group_id) values ('e3333333-3333-3333-3333-333333333333', 'sneaky', 'E:community@1220', :'gid');
\echo stranger sees only the public parade (expect: Christmas parade):
select caption from public.posts where tag like 'E:%' order by caption;
\echo friend who is not in the group sees only the parade (expect: Christmas parade):
set request.jwt.claim.sub = 'e4444444-4444-4444-4444-444444444444';
select caption from public.posts where tag like 'E:%' order by caption;
\echo through the feed view too (expect: Christmas parade):
select caption from public.post_feed where tag like 'E:%' order by caption;
\echo Mom (member) sees both (expect: Christmas parade, Family cookout):
set request.jwt.claim.sub = 'e2222222-2222-2222-2222-222222222222';
select caption from public.posts where tag like 'E:%' order by caption;
\echo signed out sees only the parade:
set role anon; set request.jwt.claim.sub = '';
select caption from public.posts where tag like 'E:%' order by caption;
\echo search as the stranger finds no cookout (expect 0):
set role authenticated; set request.jwt.claim.sub = 'e3333333-3333-3333-3333-333333333333';
select case when to_regprocedure('public.search_everything(text,int,text)') is null then 0 else jsonb_array_length(coalesce(public.search_everything('cookout', 6, 'posts')->'posts', '[]')) end;
\echo Mom leaves the group, then cannot see it (expect: Christmas parade):
set request.jwt.claim.sub = 'e2222222-2222-2222-2222-222222222222';
delete from public.group_members where group_id = :'gid' and user_id = 'e2222222-2222-2222-2222-222222222222';
select caption from public.posts where tag like 'E:%' order by caption;
reset role;
