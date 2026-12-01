\set ON_ERROR_STOP off
-- Owner dashboard and clean-up (update 50). Run after every update above, then:
--   psql -d t -f owner_test.sql
-- (it adds the storage columns and pg_cron tables the stubs lack, then loads 50_owner_1..4 itself)
-- Every line should start with "ok". Lines starting with "FAIL" are problems.
alter table storage.objects add column if not exists created_at timestamptz not null default now();
alter table storage.objects add column if not exists updated_at timestamptz not null default now();
alter table storage.objects add column if not exists metadata jsonb;
alter table auth.users add column if not exists created_at timestamptz not null default now() - interval '30 days';
create table if not exists cron.job (jobid bigserial primary key, jobname text, schedule text, command text, active boolean default true);
create table if not exists cron.job_run_details (runid bigserial, jobid bigint, status text, return_message text, start_time timestamptz);
create or replace function cron.schedule(n text, s text, cmd text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (n, s, cmd) returning jobid $$;
create or replace function cron.unschedule(n text) returns boolean language sql as $$
  with d as (delete from cron.job where jobname = n returning 1) select true $$;
insert into auth.users (id, email, created_at) values
  ('11111111-1111-1111-1111-111111111111','isaac@x', now() - interval '30 days'), ('22222222-2222-2222-2222-222222222222','mom@x', now() - interval '30 days'),
  ('33333333-3333-3333-3333-333333333333','new@x', now()) on conflict do nothing;
insert into public.profiles (id, handle) values ('11111111-1111-1111-1111-111111111111','isaac'), ('22222222-2222-2222-2222-222222222222','mom'),
  ('33333333-3333-3333-3333-333333333333','newbie') on conflict do nothing;
insert into public.moderators (user_id) values ('11111111-1111-1111-1111-111111111111') on conflict do nothing;
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
\set QUIET on
\i ../33_photo_check_1.sql
\i ../33_photo_check_2.sql
\i ../50_owner_1.sql
\i ../50_owner_2.sql
\i ../50_owner_3.sql
\i ../50_owner_4.sql
\set QUIET off
\set U 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/'
\set MOM '22222222-2222-2222-2222-222222222222'

-- 1. the daily count
set role anon; set request.jwt.claim.sub = '';
select public.owner_ping('web', 'Sevierville'); select public.owner_ping('web', 'Sevierville'); select public.owner_ping('app', 'Gatlinburg<script>');
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.owner_ping('phone', 'Kodak'); select public.owner_ping('web', 'Kodak'); -- same person, second phone: counts once
reset role;
select case when (select sum(n) from owner_daily where kind = 'visitor') = 3 then 'ok   ' else 'FAIL ' end || 'signed-out opens are counted';
select case when (select sum(n) from owner_daily where kind = 'member') = 1 then 'ok   ' else 'FAIL ' end || 'one person on two phones counts once a day';
select case when exists (select 1 from owner_daily where town = 'Gatlinburgscript') and not exists (select 1 from owner_daily where town like '%<%') then 'ok   ' else 'FAIL ' end || 'town names are cleaned';
do $$ begin for i in 1..70 loop perform public.owner_ping('web', 'Fake' || chr(65 + i % 26) || chr(65 + i / 26)); end loop; end $$;
select case when (select count(distinct town) from owner_daily) <= 61 then 'ok   ' else 'FAIL ' end || 'made-up towns stop at 60 a day (then Other)';

-- 2. nobody but the owner can read the numbers
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
\echo '(want a permission error next)'
select count(*) from public.owner_daily;
\echo '(want "Only the owner" next)'
select public.owner_report();
set role anon; set request.jwt.claim.sub = '';
\echo '(want a permission error next)'
select public.owner_report();

-- 3. videos over a minute are refused
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
\echo '(want "Videos can be up to a minute long" next)'
insert into public.posts (caption, video_url, video_meta) values ('long', :'U' || :'MOM' || '/long.mp4', '{"dur": 95}');
insert into public.posts (caption, video_url, video_meta) values ('short', :'U' || :'MOM' || '/short.mp4', '{"dur": 42}');
select case when exists (select 1 from posts where caption = 'short') and not exists (select 1 from posts where caption = 'long') then 'ok   ' else 'FAIL ' end || 'a 42 s video posts, a 95 s one does not';

-- 4. the clean-up
reset role;
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('photos', :'MOM' || '/bear.jpg', :'MOM', '{"size": 200000, "mimetype": "image/jpeg"}'),
  ('photos', :'MOM' || '/story.jpg', :'MOM', '{"size": 100000, "mimetype": "image/jpeg"}'),
  ('photos', :'MOM' || '/keep.jpg', :'MOM', '{"size": 300000, "mimetype": "image/jpeg"}'),
  ('photos', :'MOM' || '/huge.jpg', :'MOM', '{"size": 5000000, "mimetype": "image/jpeg"}');
insert into public.posts (user_id, caption, tag, image_url, created_at) values
  (:'MOM', 'old bear', 'W:bear', :'U' || :'MOM' || '/bear.jpg', now() - interval '15 days'),
  (:'MOM', 'new bear', 'W:bear', null, now() - interval '3 days'),
  (:'MOM', 'old lost dog', 'R:lostpet', null, now() - interval '16 days'),
  (:'MOM', 'old trail', 'T:mud', null, now() - interval '20 days'),
  (:'MOM', 'old story', 'story', :'U' || :'MOM' || '/story.jpg', now() - interval '25 hours'),
  (:'MOM', 'new story', 'story', null, now() - interval '2 hours'),
  (:'MOM', 'my old post', null, :'U' || :'MOM' || '/keep.jpg', now() - interval '400 days'),
  (:'MOM', 'my memory', 'M:1970', null, now() - interval '400 days'),
  (:'MOM', 'board', 'B:deal', null, now() - interval '60 days');
insert into public.groups (id, name, invite_code, created_by) values ('99999999-9999-9999-9999-999999999999', 'Fam', 'abcdefabcdef', :'MOM') on conflict do nothing;
insert into public.posts (user_id, caption, tag, group_id, created_at) values (:'MOM', 'family bear', 'W:bear', '99999999-9999-9999-9999-999999999999', now() - interval '30 days');
insert into public.news_items (id, source, title, published) values ('old', 'x', 'old news', now() - interval '9 days'), ('new', 'x', 'new news', now() - interval '2 days');
select public.owner_tidy() as tidy_result;
select case when not exists (select 1 from posts where caption in ('old bear', 'old lost dog', 'old trail')) then 'ok   ' else 'FAIL ' end || 'sightings, pets and trail reports go after 14 days';
select case when exists (select 1 from posts where caption = 'new bear') then 'ok   ' else 'FAIL ' end || 'a 3-day-old sighting stays';
select case when not exists (select 1 from posts where caption = 'old story') and exists (select 1 from posts where caption = 'new story') then 'ok   ' else 'FAIL ' end || 'stories go after 24 hours';
select case when (select count(*) from posts where caption in ('my old post', 'my memory', 'board', 'family bear')) = 4 then 'ok   ' else 'FAIL ' end || 'own posts, memories, board posts and group posts are never touched';
select case when not exists (select 1 from storage.objects where name like '%/bear.jpg' or name like '%/story.jpg') and exists (select 1 from storage.objects where name like '%/keep.jpg') then 'ok   ' else 'FAIL ' end || 'their photos go too, other photos stay';
select case when (select array_agg(id) from news_items) = '{new}' then 'ok   ' else 'FAIL ' end || 'news goes after 7 days';
select case when (select count(*) from owner_snapshots) = 1 then 'ok   ' else 'FAIL ' end || 'a size snapshot is saved';
select case when exists (select 1 from cron.job where jobname = 'smokies-owner-tidy') and not exists (select 1 from cron.job where jobname = 'smokies-story-tidy') then 'ok   ' else 'FAIL ' end || 'the clean-up runs every hour (story job folded in)';

-- 5. gone snap files
insert into public.dm_threads (id, a, b) values ('88888888-8888-8888-8888-888888888888', '11111111-1111-1111-1111-111111111111', :'MOM') on conflict do nothing;
insert into storage.objects (bucket_id, name, metadata) values ('chat-media', 'dm/88888888-8888-8888-8888-888888888888/gone.jpg', '{"size": 1}'),
  ('chat-media', 'dm/88888888-8888-8888-8888-888888888888/saved.jpg', '{"size": 1}');
insert into public.dm_messages (thread_id, sender, body, media_path, once, gone) values
  ('88888888-8888-8888-8888-888888888888', :'MOM', '', 'dm/88888888-8888-8888-8888-888888888888/gone.jpg', true, true),
  ('88888888-8888-8888-8888-888888888888', :'MOM', '', 'dm/88888888-8888-8888-8888-888888888888/saved.jpg', true, false);
select public.owner_tidy() ->> 'snap_files' as snap_files_removed;
select case when (select array_agg(name) from storage.objects where bucket_id = 'chat-media') = '{dm/88888888-8888-8888-8888-888888888888/saved.jpg}' then 'ok   ' else 'FAIL ' end || 'opened snap files are deleted, saved ones stay';

-- 6. the owner's page
insert into cron.job_run_details (jobid, status, return_message, start_time)
  select jobid, 'failed', 'boom', now() - interval '5 minutes' from cron.job where jobname = 'smokies-owner-tidy';
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.owner_report() as r \gset
reset role;
select case when (:'r'::jsonb -> 'people' ->> 'total')::int = 3 and (:'r'::jsonb -> 'people' ->> 'new_7')::int = 1 then 'ok   ' else 'FAIL ' end || 'people and sign-ups';
select case when jsonb_array_length(:'r'::jsonb -> 'people' -> 'days') = 30 and (:'r'::jsonb -> 'people' -> 'days' -> 29 ->> 'members')::int = 1 then 'ok   ' else 'FAIL ' end || '30 days of active people';
select case when :'r'::jsonb -> 'towns' -> 0 ->> 'town' = 'Sevierville' then 'ok   ' else 'FAIL ' end || 'top town';
select case when (:'r'::jsonb -> 'posts' -> 29 ->> 'posts')::int >= 1 and jsonb_array_length(:'r'::jsonb -> 'messages') = 30 then 'ok   ' else 'FAIL ' end || 'posts and message counts per day';
select case when (:'r'::jsonb -> 'space' ->> 'big_photos')::int = 1 and (:'r'::jsonb -> 'space' ->> 'db_bytes')::bigint > 0 then 'ok   ' else 'FAIL ' end || 'space used, and the one photo over 2 MB';
select case when (:'r'::jsonb -> 'overdue' ->> 'stories')::int = 0 and (:'r'::jsonb -> 'overdue' ->> 'sightings')::int = 0 then 'ok   ' else 'FAIL ' end || 'nothing overdue after the clean-up';
select case when exists (select 1 from jsonb_array_elements(:'r'::jsonb -> 'jobs') j where j ->> 'name' = 'smokies-owner-tidy' and j ->> 'last_ok' = 'false' and (j ->> 'fails_24h')::int = 1) then 'ok   ' else 'FAIL ' end || 'a failed job shows up';
select case when (:'r'::jsonb ->> 'news_overdue')::int = 0 and :'r'::jsonb ? 'photo_waiting' then 'ok   ' else 'FAIL ' end || 'news and photo check health';
select case when :'r'::text !~ '(mom@x|isaac@x|old bear|grandkids|gone\.jpg)' then 'ok   ' else 'FAIL ' end || 'no emails, posts or file names in the report';
