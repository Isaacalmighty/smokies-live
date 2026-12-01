\set ON_ERROR_STOP off
-- Photo check (update 32). Run after every update up to 30 (see README.md), then:
--   psql -d t -f photo_check_test.sql
-- (it loads 32_photo_check_1.sql and _2.sql itself after adding the storage columns the stub lacks)
-- Every line should start with "ok". Lines starting with "FAIL" are problems.
alter table storage.objects add column if not exists created_at timestamptz not null default now();
alter table storage.objects add column if not exists updated_at timestamptz not null default now();
alter table storage.objects add column if not exists metadata jsonb;
alter table storage.objects add column if not exists owner_id text;
grant update on storage.objects to authenticated;
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
\set QUIET on
\i ../32_photo_check_1.sql
\i ../32_photo_check_2.sql
\set QUIET off
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111','isaac@x'), ('22222222-2222-2222-2222-222222222222','mom@x'),
  ('33333333-3333-3333-3333-333333333333','troll@x') on conflict do nothing;
insert into public.moderators (user_id) values ('11111111-1111-1111-1111-111111111111') on conflict do nothing;
\set U 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/'
\set MOM '22222222-2222-2222-2222-222222222222'
\set TROLL '33333333-3333-3333-3333-333333333333'

-- mom posts a photo; the troll posts one, sets it as their profile photo, and sends mom a chat photo
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('photos', :'MOM' || '/cabin.jpg', :'MOM', '{"mimetype":"image/jpeg","size":1000}');
insert into public.posts (caption, image_url) values ('our cabin', :'U' || :'MOM' || '/cabin.jpg');
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('photos', :'TROLL' || '/bad1.jpg', :'TROLL', '{"mimetype":"image/jpeg","size":1000}');
insert into public.posts (caption, image_url) values ('bad', :'U' || :'TROLL' || '/bad1.jpg');
update public.profiles set avatar_url = :'U' || :'TROLL' || '/bad1.jpg' where id = :'TROLL';
select public.start_dm(:'MOM') as tid \gset
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('chat-media', 'dm/' || :'tid' || '/snap.jpg', :'TROLL', '{"mimetype":"image/jpeg"}');
insert into public.dm_messages (thread_id, body, media_path, media_kind) values (:'tid', '', 'dm/' || :'tid' || '/snap.jpg', 'photo');

-- people can't use the checker's tools
select 'FAIL people can read the to-check list' from public.photo_check_todo(10) limit 1;
select public.photo_check_done('[]');
select 'ok   people can''t read the to-check list or post results (2 permission errors above are expected)';
select count(*) as "FAIL people can read check results" from public.media_checks;
set request.jwt.claim.sub = '';
set role anon;
select public.photo_check_blocked('photo');
reset role;

-- the server check sees the 3 new files
select case when (select count(*) from public.photo_check_todo(10)) = 3 then 'ok   ' else 'FAIL ' end || 'the server check finds all 3 new files';
select public.photo_check_done(jsonb_build_array(
  jsonb_build_object('bucket', 'photos', 'name', :'MOM' || '/cabin.jpg', 'verdict', 'ok'),
  jsonb_build_object('bucket', 'photos', 'name', :'TROLL' || '/bad1.jpg', 'verdict', 'blocked', 'detail', '{"top":"FEMALE_GENITALIA_EXPOSED"}'),
  jsonb_build_object('bucket', 'chat-media', 'name', 'dm/' || :'tid' || '/snap.jpg', 'verdict', 'blocked'))) as dropped \gset
select case when (:'dropped')::jsonb @> jsonb_build_array(jsonb_build_object('bucket', 'photos', 'name', :'TROLL' || '/bad1.jpg')) and jsonb_array_length((:'dropped')::jsonb) = 2
  then 'ok   ' else 'FAIL ' end || 'the blocked files come back to be deleted (and mom''s doesn''t)';
select case when (select hidden from public.posts where caption = 'bad') then 'ok   ' else 'FAIL ' end || 'the blocked post is hidden';
select case when not (select hidden from public.posts where caption = 'our cabin') then 'ok   ' else 'FAIL ' end || 'mom''s post still shows';
select case when (select avatar_url from public.profiles where id = :'TROLL') is null then 'ok   ' else 'FAIL ' end || 'the blocked profile photo is cleared';
select case when (select media_path from public.dm_messages where thread_id = :'tid') is null then 'ok   ' else 'FAIL ' end || 'the blocked chat photo is taken out of the chat';
select case when (select owner from public.media_checks where name = 'dm/' || :'tid' || '/snap.jpg') = :'TROLL' then 'ok   ' else 'FAIL ' end || 'the uploader is known even for chat files';
select case when exists (select 1 from public.reports where kind = 'user' and target_user = :'TROLL' and status = 'open' and reason like 'Automatic photo check removed 2 %')
  then 'ok   ' else 'FAIL ' end || 'moderators get one note about the troll with the count';
select case when (select count(*) from public.reports where target_user = :'TROLL') = 1 then 'ok   ' else 'FAIL ' end || 'one card per person, not one per photo';
select case when not exists (select 1 from public.upload_pauses) then 'ok   ' else 'FAIL ' end || '2 catches don''t pause uploads yet';
select case when (select count(*) from public.photo_check_todo(10)) = 0 then 'ok   ' else 'FAIL ' end || 'checked files aren''t checked again';
update storage.objects set updated_at = now() + interval '1 minute' where name = :'MOM' || '/cabin.jpg';
select case when (select count(*) from public.photo_check_todo(10)) = 1 then 'ok   ' else 'FAIL ' end || 'a file swapped for a new one after its check is checked again';
select public.photo_check_done(jsonb_build_array(jsonb_build_object('bucket', 'photos', 'name', :'MOM' || '/cabin.jpg', 'verdict', 'error'))) \g /dev/null
select public.photo_check_done(jsonb_build_array(jsonb_build_object('bucket', 'photos', 'name', :'MOM' || '/cabin.jpg', 'verdict', 'error'))) \g /dev/null
select case when (select count(*) from public.photo_check_todo(10)) = 1 then 'ok   ' else 'FAIL ' end || 'a file that couldn''t be checked is tried again';
select public.photo_check_done(jsonb_build_array(jsonb_build_object('bucket', 'photos', 'name', :'MOM' || '/cabin.jpg', 'verdict', 'error'))) \g /dev/null
select case when (select count(*) from public.photo_check_todo(10)) = 0 then 'ok   ' else 'FAIL ' end || '...but only 3 times';
select public.photo_check_done('[{"bucket":"secret-bucket","name":"x","verdict":"blocked"}]') as other \gset
select case when :'other' = '[]' then 'ok   ' else 'FAIL ' end || 'the checker can''t be pointed at other buckets';

-- a third catch pauses the troll's uploads; mom can still upload
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into storage.objects (bucket_id, name, owner_id) values ('photos', :'TROLL' || '/bad2.jpg', :'TROLL');
reset role;
select public.photo_check_done(jsonb_build_array(jsonb_build_object('bucket', 'photos', 'name', :'TROLL' || '/bad2.jpg', 'verdict', 'blocked'))) \g /dev/null
select case when exists (select 1 from public.upload_pauses where user_id = :'TROLL') then 'ok   ' else 'FAIL ' end || '3 catches in 30 days pause uploads';
select case when (select reason from public.reports where target_user = :'TROLL' and status = 'open') like '%paused%' then 'ok   ' else 'FAIL ' end || 'the moderator note says uploads are paused';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into storage.objects (bucket_id, name, owner_id) values ('photos', :'TROLL' || '/bad3.jpg', :'TROLL');
select case when not exists (select 1 from storage.objects where name = :'TROLL' || '/bad3.jpg') then 'ok   ' else 'FAIL ' end || 'a paused person can''t upload (1 policy error above is expected)';
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into storage.objects (bucket_id, name, owner_id) values ('photos', :'MOM' || '/deer.jpg', :'MOM');
select case when exists (select 1 from storage.objects where name = :'MOM' || '/deer.jpg') then 'ok   ' else 'FAIL ' end || 'everyone else still uploads';

-- the moderator presses Dismiss: uploads back on, strikes forgiven
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.mod_act('user', :'TROLL', 'dismiss') \g /dev/null
reset role;
select case when not exists (select 1 from public.upload_pauses) then 'ok   ' else 'FAIL ' end || 'Dismiss turns uploads back on';
select case when not exists (select 1 from public.media_checks where owner = :'TROLL' and verdict = 'blocked') then 'ok   ' else 'FAIL ' end || 'and forgives the strikes';

-- the phone check telling the server: moderators hear at the 3rd try in a day
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.photo_check_blocked('photo') \g /dev/null
select public.photo_check_blocked('video') \g /dev/null
reset role;
select case when not exists (select 1 from public.reports where target_user = :'MOM') then 'ok   ' else 'FAIL ' end || '2 phone-check stops don''t bother moderators';
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.photo_check_blocked('photo') \g /dev/null
reset role;
select case when exists (select 1 from public.reports where target_user = :'MOM' and reason like '%stopped 3 %') then 'ok   ' else 'FAIL ' end || 'the 3rd in a day does';
select case when (select count(*) from public.media_tries) = 3 then 'ok   ' else 'FAIL ' end || 'signed-out calls are ignored';

-- the database starts the GitHub check only when there is something new, and not too often
select case when public.kick_photo_check() in ('nothing new', 'no key') then 'ok   ' else 'FAIL ' end || 'no key, no call';
insert into vault.decrypted_secrets values ('github_feeds_token', 'test-token');
insert into storage.objects (bucket_id, name, owner_id) values ('photos', :'MOM' || '/new.jpg', :'MOM');
select case when public.kick_photo_check() = 'started' then 'ok   ' else 'FAIL ' end || 'a new upload starts the check';
select case when public.kick_photo_check() = 'already started' then 'ok   ' else 'FAIL ' end || 'but not again within 90 seconds';
select case when (select count(*) from net.calls where url like '%photo-check.yml/dispatches') = 1 then 'ok   ' else 'FAIL ' end || 'one call to GitHub';
