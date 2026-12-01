-- Anyone can start a public group (update 48).
-- Run after every update up to 47 (see README.md), then this. It runs ../48_groups_open_1.sql and _2 itself.
-- Every line should start with "ok"; the run stops at the first FAILED.
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'mod@x'), ('bbbbbbbb-0000-0000-0000-00000000000b', 'owner@x'),
  ('cccccccc-0000-0000-0000-00000000000c', 'r1@x'), ('eeeeeeee-0000-0000-0000-00000000000e', 'r2@x'),
  ('ffffffff-0000-0000-0000-00000000000f', 'r3@x');
insert into auth.users (id, email, created_at) values ('dddddddd-0000-0000-0000-00000000000d', 'new@x', now());
insert into public.moderators (user_id) values ('aaaaaaaa-0000-0000-0000-00000000000a');

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claim.sub', uid, false); execute 'set role ' || case when uid = '' then 'anon' else 'authenticated' end; end $$;
create or replace function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.fails(q text, what text) returns void language plpgsql as $$
begin begin execute q; exception when others then raise notice 'ok: % (%)', what, sqlerrm; return; end; raise exception 'FAILED: % was allowed', what; end $$;

-- the world before update 48: 8 starter groups (one with a post), a group waiting for approval, a family group
insert into public.groups (name, emoji, color, created_by, visibility, status, topic)
select n, '🏕️', '#3f8f4f', 'aaaaaaaa-0000-0000-0000-00000000000a', 'public', 'live', 'outdoors' from unnest(array[
  'Hiking the Smokies', 'Fishing the creeks and lakes', 'Yard sales and swaps', 'Smokies photography',
  'Neighbors helping neighbors', 'Local eats', 'Church and community', 'Sevier County history']) n;
insert into public.posts (user_id, caption, group_id) select 'aaaaaaaa-0000-0000-0000-00000000000a', 'Welcome', id from public.groups where name = 'Local eats';
insert into public.groups (name, created_by, visibility, status) values ('Waiting group', 'eeeeeeee-0000-0000-0000-00000000000e', 'public', 'pending');
insert into public.groups (name, created_by, visibility, status) values ('Harker family', 'bbbbbbbb-0000-0000-0000-00000000000b', 'private', 'live') returning id as fam \gset
insert into public.posts (user_id, caption, group_id) values ('bbbbbbbb-0000-0000-0000-00000000000b', 'Sunday dinner', :'fam');

\i ../48_groups_open_1.sql
\i ../48_groups_open_1.sql
\i ../48_groups_open_2.sql
\i ../48_groups_open_2.sql
reset role;
select pg_temp.ok((select count(*) = 0 from public.groups where name in ('Hiking the Smokies', 'Local eats', 'Sevier County history')), 'starter groups are gone');
select pg_temp.ok((select count(*) = 0 from public.posts where caption = 'Welcome'), 'and the post in them');
select pg_temp.ok((select status = 'live' from public.groups where name = 'Waiting group'), 'group that was waiting is public now');
select pg_temp.ok((select visibility = 'private' from public.groups where id = :'fam'), 'family group untouched');
select pg_temp.ok((select count(*) = 1 from public.posts where group_id = :'fam'), 'family posts untouched');

-- starting a group
select pg_temp.as_user('dddddddd-0000-0000-0000-00000000000d');
select pg_temp.fails($q$ select public.create_public_group('Brand new', '', null, null, null, null) $q$, 'account less than a day old');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select id as pub from public.create_public_group('Creek Fishing', '🎣', '#3a7ca5', 'fishing', 'Trout talk', 'Townsend') \gset
select pg_temp.ok((select status = 'live' and visibility = 'public' from public.groups where id = :'pub'), 'new public group is live right away');
select pg_temp.ok((select count(*) = 1 from public.group_members where group_id = :'pub' and user_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 'owner is a member');
select pg_temp.fails($q$ select public.create_public_group('creek  fishing!', '', null, null, null, null) $q$, 'copying another group''s name');
select pg_temp.fails($q$ select public.create_public_group('  x ', '', null, null, null, null) $q$, 'no real name');
select public.create_public_group('Group two', '', null, null, null, null);
select public.create_public_group('Group three', '', null, null, null, null);
select pg_temp.fails($q$ select public.create_public_group('Group four', '', null, null, null, null) $q$, 'a 4th public group');
update public.groups set name = 'Creek Fishing Club' where id = :'pub';
select pg_temp.ok((select status = 'live' and name = 'Creek Fishing Club' from public.groups where id = :'pub'), 'renaming keeps it live');
update public.groups set visibility = 'private', status = 'live' where id = :'pub';
select pg_temp.ok((select visibility = 'public' from public.groups where id = :'pub'), 'owner can''t flip it private');
update public.groups set visibility = 'public' where id = :'fam';
reset role;
select pg_temp.ok((select visibility = 'private' from public.groups where id = :'fam'), 'family group can''t go public');

-- reports
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
select pg_temp.fails($q$ select public.report_group('$q$ || :'pub' || $q$', 'mine') $q$, 'reporting your own group');
select pg_temp.fails($q$ select public.report_group('$q$ || :'fam' || $q$', 'x') $q$, 'reporting a family group');
select pg_temp.as_user('dddddddd-0000-0000-0000-00000000000d');
select pg_temp.ok(public.report_group(:'pub', 'spam') = 'sent', 'brand new account can report');
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(public.report_group(:'pub', 'spam') = 'sent', 'first report sent');
select pg_temp.ok(public.report_group(:'pub', 'spam again') = 'already', 'same person twice counts once');
select pg_temp.fails($q$ select * from public.group_reports $q$, 'reading who reported');
select pg_temp.as_user('eeeeeeee-0000-0000-0000-00000000000e');
select pg_temp.ok(public.report_group(:'pub', 'spam') = 'sent', 'second grown-up report, still up (new account doesn''t count)');
reset role;
select pg_temp.ok((select status = 'live' from public.groups where id = :'pub'), 'still live after 2 counted reports');
select pg_temp.ok((select count(*) = 3 from public.reports where target_user = 'bbbbbbbb-0000-0000-0000-00000000000b' and reason like 'Group "Creek Fishing Club"%'), 'reports reach the moderator page');
select pg_temp.as_user('ffffffff-0000-0000-0000-00000000000f');
select pg_temp.ok(public.report_group(:'pub', 'spam') = 'hidden', 'third grown-up report hides it');
reset role;
select pg_temp.ok((select status = 'hidden' from public.groups where id = :'pub'), 'group is hidden');
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
update public.groups set status = 'live' where id = :'pub';
reset role;
select pg_temp.ok((select status = 'hidden' from public.groups where id = :'pub'), 'owner can''t undo it');
select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.review_group(:'pub', 'live');
reset role;
select pg_temp.ok((select status = 'live' from public.groups where id = :'pub') and (select count(*) = 0 from public.group_reports where group_id = :'pub'), 'moderator brings it back and reports reset');
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok(public.report_group(:'pub', 'again') = 'sent', 'one new report doesn''t hide it again');
select 'ALL PASSED' as result;
