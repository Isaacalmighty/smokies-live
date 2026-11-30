\set ON_ERROR_STOP off
-- people: 1 isaac, 2 mom, 3 stranger, 4 sis
insert into auth.users values ('11111111-1111-1111-1111-111111111111','isaac@x'),('22222222-2222-2222-2222-222222222222','mom@x'),('33333333-3333-3333-3333-333333333333','stranger@x'),('44444444-4444-4444-4444-444444444444','sis@x') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.start_dm('22222222-2222-2222-2222-222222222222') as tid \gset
-- a snap (disappears) and a kept photo, no words
insert into storage.objects (bucket_id, name) values ('chat-media', 'dm/' || :'tid' || '/a.jpg'), ('chat-media', 'dm/' || :'tid' || '/b.jpg'), ('chat-media', 'dm/' || :'tid' || '/c.jpg');
insert into public.dm_messages (thread_id, body, media_path, media_kind, once) values (:'tid', '', 'dm/' || :'tid' || '/a.jpg', 'photo', true) returning id as snap \gset
insert into public.dm_messages (thread_id, body, media_path, media_kind) values (:'tid', 'look', 'dm/' || :'tid' || '/b.jpg', 'photo');
insert into public.dm_messages (thread_id, body, media_path, media_kind, once) values (:'tid', '', 'dm/' || :'tid' || '/c.jpg', 'video', true) returning id as snap2 \gset
insert into public.dm_messages (thread_id, body) values (:'tid', '');                                         -- error: empty
insert into public.dm_messages (thread_id, body, media_path) values (:'tid', '', 'dm/00000000-0000-0000-0000-000000000000/x.jpg'); -- error: other folder
insert into public.dm_messages (thread_id, body, media_path, once, gone) values (:'tid', '', 'dm/' || :'tid' || '/z.jpg', true, true); -- error: pre-gone
insert into public.dm_messages (thread_id, body, media_path, saved_by) values (:'tid', '', 'dm/' || :'tid' || '/z.jpg', '11111111-1111-1111-1111-111111111111'); -- error: pre-saved
select 'thread line (snap last)', last_text from public.dm_threads where id = :'tid';
select 'sender opening own snap does nothing', public.saw_snap('dm', :snap);
-- stranger can't see the files or touch the snap
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select 'stranger sees chat files', count(*) from storage.objects where bucket_id = 'chat-media';
select public.saw_snap('dm', :snap);  -- error
select 'stranger save', public.save_snap('dm', :snap);
insert into storage.objects (bucket_id, name) values ('chat-media', 'dm/' || :'tid' || '/evil.jpg'); -- error
-- mom
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'mom sees chat files', count(*) from storage.objects where bucket_id = 'chat-media';
select 'mom notification', kind, n, text from public.notifications where kind = 'dm';
delete from storage.objects where name like '%/b.jpg';
select 'mom cannot delete kept photo', count(*) from storage.objects where name like '%/b.jpg';
delete from storage.objects where name like '%/a.jpg';
select 'mom cannot delete unopened snap', count(*) from storage.objects where name like '%/a.jpg';
select 'mom opens snap -> files to delete', public.saw_snap('dm', :snap);
delete from storage.objects where name like '%/a.jpg';
select 'snap file deleted', count(*) from storage.objects where name like '%/a.jpg';
select public.snap_cleared('dm', :snap);
select 'snap row after', once, gone, media_path is null as cleared from public.dm_messages where id = :snap;
-- mom opens the video snap and saves it
select 'mom opens video', public.saw_snap('dm', :snap2);
select 'mom saves it', public.save_snap('dm', :snap2);
delete from storage.objects where name like '%/c.jpg';
select 'saved file kept', count(*) from storage.objects where name like '%/c.jpg';
select 'saved row', once, gone, saved_by is not null from public.dm_messages where id = :snap2;
-- group chat
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select (public.create_group('Family')).id as gid \gset
select 'added', public.add_group_people(:'gid', array['22222222-2222-2222-2222-222222222222','44444444-4444-4444-4444-444444444444']::uuid[]);
insert into public.group_messages (group_id, body) values (:'gid', 'hi all');
insert into storage.objects (bucket_id, name) values ('chat-media', 'g/' || :'gid' || '/s.jpg');
insert into public.group_messages (group_id, media_path, media_kind, once) values (:'gid', 'g/' || :'gid' || '/s.jpg', 'photo', true) returning id as gs \gset
select 'group line', last_text from public.groups where id = :'gid';
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select 'stranger sees group chat', count(*) from public.group_messages;
insert into public.group_messages (group_id, body) values (:'gid', 'sneak'); -- error
select public.add_group_people(:'gid', array['33333333-3333-3333-3333-333333333333']::uuid[]); -- error
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'mom sees group chat', count(*) from public.group_messages;
select 'mom group notes (one, folded)', kind, n, text from public.notifications where kind = 'group_msg';
select 'mom opens group snap (sis has not)', public.saw_snap('group', :gs);
delete from storage.objects where name like '%/s.jpg';
select 'group snap still there', count(*) from storage.objects where name like '%/s.jpg';
select public.read_group_chat(:'gid');
select 'mom unread group notes', count(*) from public.notifications where kind = 'group_msg' and read_at is null;
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select 'sis opens -> delete', public.saw_snap('group', :gs);
delete from storage.objects where name like '%/s.jpg';
select 'group snap gone', count(*) from storage.objects where name like '%/s.jpg';
reset role;
select 'kinds kept', pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check';
