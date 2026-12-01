-- Marketplace (update 45) and public groups (update 46).
-- Run after every update up to 33 (see README.md), then ../45_market_1.sql, _2, ../46_public_groups_1.sql, _2, _3, then this.
-- Every line should start with "ok"; the run stops at the first FAILED.
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'mod@x'), ('bbbbbbbb-0000-0000-0000-00000000000b', 'seller@x'),
  ('cccccccc-0000-0000-0000-00000000000c', 'buyer@x'), ('eeeeeeee-0000-0000-0000-00000000000e', 'r1@x'),
  ('ffffffff-0000-0000-0000-00000000000f', 'r2@x');
insert into auth.users (id, email, created_at) values ('dddddddd-0000-0000-0000-00000000000d', 'new@x', now());
insert into public.moderators (user_id) values ('aaaaaaaa-0000-0000-0000-00000000000a');

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claim.sub', uid, false); execute 'set role ' || case when uid = '' then 'anon' else 'authenticated' end; end $$;
create or replace function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.fails(q text, what text) returns void language plpgsql as $$
begin begin execute q; exception when others then raise notice 'ok: % (%)', what, sqlerrm; return; end; raise exception 'FAILED: % was allowed', what; end $$;
create or replace function pg_temp.sell(cap text, ttl text, k text default 'sell', pr int default 20) returns uuid language plpgsql as $$
declare pid uuid; begin
  insert into public.posts (caption, tag, place_name) values (cap, 'S:' || k, 'Sevierville') returning id into pid;
  insert into public.listings (post_id, kind, title, price, town) values (pid, k, ttl, pr, 'Sevierville');
  return pid; end $$;

------------------------------------------------------------------ MARKETPLACE
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.sell('Solid oak, seats 6', 'Kitchen table') as t1 \gset
select pg_temp.ok((select status = 'active' and expires_at between now() + interval '29 days' and now() + interval '31 days' from public.listings where post_id = :'t1'), 'new listing is active for 30 days');
select pg_temp.fails($q$ select pg_temp.sell('a', 'No price', 'sell', null) $q$, 'selling with no price');
select pg_temp.fails($q$ select pg_temp.sell('Deal at https://scam.example', 'Phone') $q$, 'web link in listing words');
select pg_temp.fails($q$ select pg_temp.sell('call me', 'See www.scam.biz') $q$, 'web link in title');
select pg_temp.fails($q$ select pg_temp.sell('cheap! go to bit.ly/x', 'Couch') $q$, 'short link in listing words');
select pg_temp.sell('Come get it', 'Firewood', 'free', 50) as t2 \gset
select pg_temp.ok((select price = 0 from public.listings where post_id = :'t2'), 'free things cost $0 whatever the phone says');
insert into public.posts (caption) values ('just a photo');
select pg_temp.fails($q$ insert into public.listings (post_id, title, price) select id, 'x', 1 from public.posts where tag is null limit 1 $q$, 'listing on a post that is not a listing');
select pg_temp.fails($q$ update public.listings set photos = array['https://evil.example/x.jpg'] where post_id = (select post_id from public.listings limit 1) $q$, 'photo from somewhere else');
select pg_temp.fails($q$ update public.posts set caption = 'now see https://scam.example' where tag = 'S:sell' $q$, 'adding a link to a listing later');
update public.listings set expires_at = now() + interval '1 year' where post_id = :'t1';
select pg_temp.ok((select expires_at < now() + interval '31 days' from public.listings where post_id = :'t1'), 'renew can''t go past 30 days');
update public.listings set status = 'sold' where post_id = :'t2';
select pg_temp.ok((select sold_at is not null from public.listings where post_id = :'t2'), 'marking sold stamps the time');

select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) = 2 from public.listings), 'buyer sees listings');
update public.listings set price = 1 where post_id = :'t1';
select pg_temp.ok((select price = 20 from public.listings where post_id = :'t1'), 'buyer can''t change a seller''s listing');
select pg_temp.fails($q$ insert into public.listings (post_id, title, price) values ('$q$ || :'t1' || $q$', 'mine now', 1) $q$, 'listing someone else''s post');
select pg_temp.ok((select (public.seller_info('bbbbbbbb-0000-0000-0000-00000000000b') ->> 'sold')::int = 1), 'seller info counts sold things');
select pg_temp.as_user('');
select pg_temp.ok((select count(*) = 2 from public.listings), 'signed-out visitors can browse');

-- blocking hides the seller's listings
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
insert into public.blocks (blocked) values ('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*) = 0 from public.listings), 'blocked seller''s listings disappear');
select pg_temp.ok((select public.seller_info('bbbbbbbb-0000-0000-0000-00000000000b') is null), 'and so does their seller info');
delete from public.blocks where blocked = 'bbbbbbbb-0000-0000-0000-00000000000b';

-- three reports take a listing down for everyone
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c'); insert into public.reports (kind, post_id, reason) values ('post', :'t1', 'Scam');
select pg_temp.as_user('eeeeeeee-0000-0000-0000-00000000000e'); insert into public.reports (kind, post_id, reason) values ('post', :'t1', 'Scam');
select pg_temp.as_user('ffffffff-0000-0000-0000-00000000000f'); insert into public.reports (kind, post_id, reason) values ('post', :'t1', 'Scam');
select pg_temp.ok((select count(*) = 1 from public.listings), 'reported listing hidden from others');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.fails($q$ update public.posts set hidden = false where id = '$q$ || :'t1' || $q$' $q$, 'seller un-hiding a taken-down listing');
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) = 1 from public.listings), 'seller can''t bring a taken-down listing back');

-- brand-new accounts get 3 listings a day
select pg_temp.as_user('dddddddd-0000-0000-0000-00000000000d');
select pg_temp.sell('a', 'One'); select pg_temp.sell('b', 'Two'); select pg_temp.sell('c', 'Three');
select pg_temp.fails($q$ select pg_temp.sell('d', 'Four') $q$, 'a 4th listing from a day-old account');

------------------------------------------------------------------ GROUPS
-- family groups stay private, whatever the phone tries
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select id as fam from public.create_group('Harker family') \gset
insert into public.posts (caption, group_id) values ('family only', :'fam');
update public.groups set visibility = 'public', status = 'live' where id = :'fam';
select pg_temp.ok((select visibility = 'private' from public.groups where id = :'fam'), 'a family group can''t be made public');
insert into public.groups (name, visibility, status) values ('Sneaky', 'public', 'live');
select pg_temp.ok((select visibility = 'private' from public.groups where name = 'Sneaky'), 'a group made directly is always private');
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) = 0 from public.groups where id = :'fam'), 'outsider can''t see the family group');
select pg_temp.ok((select count(*) = 0 from public.posts where group_id = :'fam'), 'outsider can''t read family posts');
select pg_temp.ok((select count(*) = 0 from public.public_groups() where id = :'fam'), 'family group never listed as public');

-- a new public group waits for a moderator
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select id as pub from public.create_public_group('Creek Fishing', '🎣', '#3a7ca5', 'fishing', 'Trout talk', 'Townsend') \gset
select pg_temp.ok((select status = 'pending' from public.groups where id = :'pub'), 'new public group starts waiting');
select pg_temp.ok((select count(*) = 1 from public.public_groups() where id = :'pub'), 'owner sees their waiting group');
select pg_temp.fails($q$ select public.create_public_group('creek  fishing!', '', null, null, null, null) $q$, 'copying another public group''s name');
select pg_temp.fails($q$ select public.review_group('$q$ || :'pub' || $q$', 'live') $q$, 'owner approving their own group');
insert into public.posts (caption, group_id) values ('first cast', :'pub');
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) = 0 from public.public_groups() where id = :'pub'), 'others can''t see it while waiting');
select pg_temp.ok((select count(*) = 0 from public.posts where group_id = :'pub'), 'or its posts');
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.review_group(:'pub', 'live');
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok((select members = 1 and not joined from public.public_groups() where id = :'pub'), 'approved group is listed with its member count');
select pg_temp.ok((select count(*) = 1 from public.posts where group_id = :'pub'), 'anyone can read a public group');
select pg_temp.fails($q$ insert into public.comments (post_id, body) select id, 'hi' from public.posts where group_id = '$q$ || :'pub' || $q$' $q$, 'commenting before joining');
select pg_temp.fails($q$ insert into public.posts (caption, group_id) values ('x', '$q$ || :'pub' || $q$') $q$, 'posting before joining');
select public.join_public_group(:'pub');
insert into public.comments (post_id, body) select id, 'nice' from public.posts where group_id = :'pub';
insert into public.posts (caption, group_id) values ('caught a brown', :'pub');
select pg_temp.ok((select count(*) = 2 from public.posts where group_id = :'pub'), 'member posts and comments');
select pg_temp.fails($q$ insert into public.group_messages (group_id, body) values ('$q$ || :'pub' || $q$', 'hey all') $q$, 'group chat in a public group');
select pg_temp.as_user('');
select pg_temp.ok((select count(*) = 2 from public.posts where group_id = :'pub'), 'signed-out visitors can read it too');
select pg_temp.ok((select count(*) = 0 from public.posts where group_id = :'fam'), 'but never a family group');
reset role;
select pg_temp.ok((select count(*) = 0 from public.notifications where group_id = :'pub' and kind in ('group_post', 'group_join')), 'public group posts and joins ping nobody');

-- removed people stay out
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
delete from public.group_members where group_id = :'pub' and user_id = 'cccccccc-0000-0000-0000-00000000000c';
select invite_code as code from public.groups where id = :'pub' \gset
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.fails($q$ select public.join_public_group('$q$ || :'pub' || $q$') $q$, 'rejoining after being removed');
select pg_temp.fails($q$ select public.join_group('$q$ || :'code' || $q$') $q$, 'rejoining with the invite code');

-- renaming sends it back for a look; a take-down stops posting
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
update public.groups set name = 'Buy followers here' where id = :'pub';
select pg_temp.ok((select status = 'pending' from public.groups where id = :'pub'), 'renamed public group waits again');
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.review_group(:'pub', 'hidden', 'Spam');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.fails($q$ insert into public.posts (caption, group_id) values ('x', '$q$ || :'pub' || $q$') $q$, 'posting in a taken-down group');
select pg_temp.ok((select note = 'Spam' from public.public_groups() where id = :'pub'), 'owner sees why');
-- deleting a public group with members works
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.review_group(:'pub', 'live');
select pg_temp.as_user('eeeeeeee-0000-0000-0000-00000000000e'); select public.join_public_group(:'pub');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
delete from public.groups where id = :'pub';
select pg_temp.ok((select count(*) = 0 from public.groups where id = :'pub'), 'owner can delete a public group with members');
-- family group posts still tell the family
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
reset role;
insert into public.group_members (group_id, user_id) values (:'fam', 'cccccccc-0000-0000-0000-00000000000c');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.posts (caption, group_id) values ('Sunday dinner', :'fam');
reset role;
select pg_temp.ok((select count(*) >= 1 from public.notifications where group_id = :'fam' and kind in ('group_post', 'tag') and user_id = 'cccccccc-0000-0000-0000-00000000000c'), 'family posts still notify the family');

-- starter groups
\i ../46_public_groups_3.sql
\i ../46_public_groups_3.sql
select pg_temp.ok((select count(*) = 8 from public.groups where visibility = 'public' and status = 'live'), '8 starter groups, made once');
select 'ALL PASSED' as result;
