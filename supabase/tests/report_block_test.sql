\set ON_ERROR_STOP off
-- Report and block (update 20). Run after the update 5 setup in README.md, then: psql -d t -f ../20_report_block_1.sql -f ../20_report_block_2.sql -f ../20_report_block_3.sql -f ../20_report_block_4.sql -f report_block_test.sql
-- people: 1 isaac (moderator), 2 mom, 3 troll, 4 neighbor
insert into auth.users values ('11111111-1111-1111-1111-111111111111','isaac@x'),('22222222-2222-2222-2222-222222222222','mom@x'),('33333333-3333-3333-3333-333333333333','troll@x'),('44444444-4444-4444-4444-444444444444','neighbor@x') on conflict do nothing;
update public.profiles set handle = split_part(u.email, '@', 1) from auth.users u where u.id = profiles.id;

set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.posts (caption) values ('isaac sunset');
select (public.create_group('Family')).id as gid \gset
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.posts (caption) values ('troll junk');
insert into public.comments (post_id, body) select id, 'mean comment' from public.posts where caption = 'isaac sunset';
select public.start_dm('11111111-1111-1111-1111-111111111111') as tid \gset
insert into public.dm_messages (thread_id, body) values (:'tid', 'nasty message');
select 'troll is moderator?', public.mod_status();
select public.mod_reports();                                         -- error: only moderators
insert into public.moderators (user_id) values (auth.uid());         -- error: nobody can make themselves a moderator
reset role; select id as tpost from public.posts where caption = 'troll junk' \gset
select id as cid from public.comments where body = 'mean comment' \gset
select id as mid from public.dm_messages where body = 'nasty message' \gset

-- reports: mom, neighbor and isaac report the troll's post (3 people hides it)
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into public.reports (kind, post_id, reason) values ('post', :'tpost', 'Spam');
insert into public.reports (kind, post_id, reason) values ('post', :'tpost', 'Spam again');   -- skipped: already reported
insert into public.reports (kind, message_id, reason) values ('message', :'mid', 'not mine');  -- error: mom can't see that message
insert into public.reports (kind, target_user, reason) values ('user', '22222222-2222-2222-2222-222222222222', 'me');  -- skipped: can't report yourself
select 'mom report rows', count(*) from public.reports;
update public.reports set status = 'dismissed';                       -- error/no-op: reporters can't change reports
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
insert into public.reports (kind, post_id, reason) values ('post', :'tpost', 'Mean or bullying');
select 'neighbor still sees troll post (2 reports)', count(*) from public.posts where id = :'tpost';
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.reports (kind, post_id, reason) values ('post', :'tpost', 'Spam');
insert into public.reports (kind, comment_id, reason) values ('comment', :'cid', 'Mean or bullying');
insert into public.reports (kind, message_id, reason) values ('message', :'mid', 'Violence or threats');
insert into public.reports (kind, target_user, reason) values ('user', '33333333-3333-3333-3333-333333333333', 'Scam or fake');
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select 'neighbor sees troll post after 3 reports (want 0)', count(*) from public.posts where id = :'tpost';
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select 'troll still sees own post (want 1)', count(*) from public.posts where id = :'tpost';

-- block: isaac blocks the troll
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.blocks (blocked) values ('33333333-3333-3333-3333-333333333333');
select 'isaac sees troll profile (want 0)', count(*) from public.profiles where handle = 'troll';
select 'isaac sees troll comment (want 0)', count(*) from public.comments where id = :'cid';
select 'isaac sees troll conversation (want 0)', count(*) from public.dm_threads;
select 'isaac sees troll messages (want 0)', count(*) from public.dm_messages;
select 'isaac notifications from troll (want 0)', count(*) from public.notifications where actor = '33333333-3333-3333-3333-333333333333';
select 'isaac comment count on own post (want 0)', comment_count from public.post_feed where caption = 'isaac sunset';
select 'isaac blocked list', handle from public.my_blocks();
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select 'troll sees isaac profile (want 0)', count(*) from public.profiles where handle = 'isaac';
select 'troll sees isaac post (want 0)', count(*) from public.posts where caption = 'isaac sunset';
insert into public.comments (post_id, body) select id, 'again' from public.posts where caption = 'isaac sunset';  -- inserts nothing (can't see it)
insert into public.dm_messages (thread_id, body) values (:'tid', 'still here');   -- error: blocked
select public.start_dm('11111111-1111-1111-1111-111111111111');                  -- error: blocked
select 'troll can see own block rows (want 0)', count(*) from public.blocks;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'mom still sees troll profile (want 1)', count(*) from public.profiles where handle = 'troll';
select 'mom still sees troll comment (want 1)', count(*) from public.comments where id = :'cid';

-- moderator
reset role; insert into public.moderators (user_id) values ('11111111-1111-1111-1111-111111111111');
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'mod status', public.mod_status();
select 'card', x->>'kind', x->>'people', x->>'hidden', x->'snapshot'->>'handle', coalesce(x->'snapshot'->>'caption', x->'snapshot'->>'body') from jsonb_array_elements(public.mod_reports()) x order by 2;
select public.mod_act('message', :'mid', 'remove');
reset role; select 'message deleted (want 0)', count(*) from public.dm_messages where id = :'mid';
select 'report keeps a copy', snapshot->>'body', status, action from public.reports where kind = 'message';
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.mod_act('post', :'tpost', 'ban');
select 'open after ban (want 0)', public.mod_status()->>'open';
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.posts (caption) values ('banned post');                       -- error: banned
insert into public.likes (post_id) values (:'tpost');                            -- error: banned
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'mom sees banned troll profile (want 0)', count(*) from public.profiles where handle = 'troll';
select 'mom sees banned troll comment (want 0)', count(*) from public.comments where id = :'cid';
set role anon; set request.jwt.claim.sub = '';
select 'anon sees isaac post (want 1)', count(*) from public.post_feed where caption = 'isaac sunset';
select 'anon sees troll post (want 0)', count(*) from public.post_feed where caption = 'troll junk';
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'handled cards', count(*) from jsonb_array_elements(public.mod_reports('done'));
select public.mod_act('post', :'tpost', 'restore');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'mom sees troll post after restore (want 1)', count(*) from public.posts where id = :'tpost';
select 'mom sees troll profile after restore (want 1)', count(*) from public.profiles where handle = 'troll';
-- groups stay private: the moderator rule never opens a group to outsiders
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.posts (caption, group_id) values ('family only', :'gid');
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select 'neighbor sees family post (want 0)', count(*) from public.posts where caption = 'family only';
-- unblock brings things back
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
delete from public.blocks where blocked = '33333333-3333-3333-3333-333333333333';
select 'isaac sees troll profile after unblock (want 1)', count(*) from public.profiles where handle = 'troll';
-- family group chat (update 17 chat snaps), when it exists: a block hides each other's group messages
reset role;
do $$ begin
  if to_regclass('public.group_messages') is not null then
    insert into public.group_members (group_id, user_id) select id, '33333333-3333-3333-3333-333333333333' from public.groups where name = 'Family' on conflict do nothing;
    insert into public.group_messages (group_id, sender, body) select id, '33333333-3333-3333-3333-333333333333', 'troll in family chat' from public.groups where name = 'Family';
    insert into public.blocks (blocker, blocked) values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333') on conflict do nothing;
  end if;
end $$;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'isaac sees blocked troll in group chat (want 0)', count(*) from public.group_messages where body = 'troll in family chat';
