\set ON_ERROR_STOP off
-- Safety locks (update 30). Run after every earlier update (see README.md), then:
--   psql -d t -f ../30_harden_1.sql -f ../30_harden_2.sql -f ../30_harden_3.sql -f harden_test.sql
-- Every line should start with "ok". Lines starting with "FAIL" are problems.
-- people: 1 isaac (moderator), 2 mom, 3 troll, 4 neighbor, 5 and 6 brand-new throwaway accounts
alter table auth.users add column if not exists created_at timestamptz not null default now();
insert into auth.users (id, email, created_at) values
  ('11111111-1111-1111-1111-111111111111','isaac@x', now() - interval '30 days'), ('22222222-2222-2222-2222-222222222222','mom@x', now() - interval '30 days'),
  ('33333333-3333-3333-3333-333333333333','troll@x', now() - interval '30 days'), ('44444444-4444-4444-4444-444444444444','neighbor@x', now() - interval '30 days'),
  ('55555555-5555-5555-5555-555555555555','new1@x', now()), ('66666666-6666-6666-6666-666666666666','new2@x', now()) on conflict do nothing;
insert into public.moderators (user_id) values ('11111111-1111-1111-1111-111111111111') on conflict do nothing;
\set U 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/'
\set MOM '22222222-2222-2222-2222-222222222222'
\set TROLL '33333333-3333-3333-3333-333333333333'

-- mom has a photo post, a photo file, and a friends-only post
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into storage.objects (bucket_id, name) values ('photos', :'MOM' || '/grandkids.jpg');
insert into public.posts (caption, image_url) values ('grandkids', :'U' || :'MOM' || '/grandkids.jpg');
insert into public.posts (caption, friends_only) values ('friends only news', true);
select (public.create_group('Family')).invite_code as code \gset
select case when length(:'code') = 12 then 'ok   ' else 'FAIL ' end || 'new invite codes are 12 characters';

-- 1. server time
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.posts (caption, tag, created_at) values ('fake road closed', 'R:closed', '2099-01-01');
select case when max(created_at) < now() + interval '1 minute' then 'ok   ' else 'FAIL ' end || 'a post can''t be dated in the future' from public.posts where caption = 'fake road closed';
select public.start_dm(:'MOM') as tid \gset
select set_config('my.tid', :'tid', false) \g /dev/null
do $$ declare i int; begin
  for i in 1..35 loop insert into public.dm_messages (thread_id, body, created_at) values (current_setting('my.tid')::uuid, 'spam ' || i, '2000-01-01'); end loop;
  raise notice 'FAIL back-dated messages dodged the 30 a minute limit';
exception when others then raise notice 'ok   back-dating can''t dodge the message limit (%)', sqlerrm; end $$;

-- 2. photo links
do $$ begin insert into public.posts (caption, image_url) values ('pixel', 'https://evil.example/track.gif');
  raise notice 'FAIL a post took an outside web address as its photo'; exception when others then raise notice 'ok   outside photo addresses are refused'; end $$;
do $$ begin insert into public.posts (caption, image_url) values ('xss', 'x" onerror="alert(1)');
  raise notice 'FAIL a post took a script trick as its photo'; exception when others then raise notice 'ok   script tricks in photo links are refused'; end $$;
do $$ begin insert into public.posts (caption, tag, image_url) values ('steal', 'story', 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/22222222-2222-2222-2222-222222222222/grandkids.jpg');
  raise notice 'FAIL a post pointed at someone else''s photo'; exception when others then raise notice 'ok   a post can''t point at someone else''s photo'; end $$;
do $$ begin update public.profiles set avatar_url = 'https://evil.example/me.png' where id = auth.uid();
  raise notice 'FAIL profile photo took an outside address'; exception when others then raise notice 'ok   profile photos must be your own upload'; end $$;
insert into public.posts (caption, image_url) values ('my own photo', :'U' || :'TROLL' || '/a.jpg');
select case when count(*) = 1 then 'ok   ' else 'FAIL ' end || 'your own uploaded photo still works' from public.posts where caption = 'my own photo';

-- clean-up only deletes the author's files, even for an old post that slipped in before the fix
reset role;
insert into public.posts (user_id, caption, tag, image_url, created_at) values (:'TROLL', 'old trick', 'R:closed', :'U' || :'MOM' || '/grandkids.jpg', now() - interval '3 days');
select public.tidy_alerts() as removed \gset
select case when count(*) = 1 then 'ok   ' else 'FAIL ' end || 'clean-up left mom''s photo alone (removed ' || :'removed' || ' old reports)' from storage.objects where name = :'MOM' || '/grandkids.jpg';

-- 3. taken down stays down
select id as tpost from public.posts where caption = 'fake road closed' \gset
update public.posts set hidden = true where id = :'tpost';
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
update public.posts set hidden = false where id = :'tpost';
reset role;
select case when hidden then 'ok   ' else 'FAIL ' end || 'the author can''t switch a removed post back on' from public.posts where id = :'tpost';

-- 4. photos folder listing
set role anon; set request.jwt.claim.sub = '';
select case when count(*) = 0 then 'ok   ' else 'FAIL ' end || 'strangers can''t list the photos folder' from storage.objects where bucket_id = 'photos';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select case when count(*) = 0 then 'ok   ' else 'FAIL ' end || 'signed-in people can''t list other people''s photos' from storage.objects where bucket_id = 'photos' and name like :'MOM' || '/%';
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select case when count(*) = 1 then 'ok   ' else 'FAIL ' end || 'you can still list (and delete) your own photos' from storage.objects where bucket_id = 'photos' and name like :'MOM' || '/%';

-- 5. friends and blocks are private
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select public.add_friend('11111111-1111-1111-1111-111111111111');
insert into public.blocks (blocked) values ('55555555-5555-5555-5555-555555555555');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.add_friend('44444444-4444-4444-4444-444444444444');
select case when public.are_friends(auth.uid(), '44444444-4444-4444-4444-444444444444') then 'ok   ' else 'FAIL ' end || 'you can see your own friendships';
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select case when not public.are_friends('11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444') then 'ok   ' else 'FAIL ' end || 'a stranger can''t check who is friends with whom';
select case when not public.blocked_between('44444444-4444-4444-4444-444444444444', '55555555-5555-5555-5555-555555555555') then 'ok   ' else 'FAIL ' end || 'a stranger can''t check who blocked whom';
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select case when public.blocked_between('44444444-4444-4444-4444-444444444444', auth.uid()) then 'ok   ' else 'FAIL ' end || 'blocks still work for the people involved';
do $$ begin perform public.start_dm('44444444-4444-4444-4444-444444444444'); raise notice 'FAIL blocked person could start a conversation';
exception when others then raise notice 'ok   blocked person still can''t message'; end $$;

-- 6. invite code guessing
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select case when (public.join_group('WRONG1')).id is null then 'ok   ' else 'FAIL ' end || 'a wrong code joins nothing';
do $$ declare i int; begin
  for i in 1..12 loop perform public.join_group('GUESS' || i); end loop;
  raise notice 'FAIL 12 wrong guesses in a row were allowed';
exception when others then raise notice 'ok   guessing stops after 10 wrong tries (%)', sqlerrm; end $$;
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select case when (public.join_group(lower(:'code'))).id is not null then 'ok   ' else 'FAIL ' end || 'the right code still works';

-- 7. pretend names
do $$ begin update public.profiles set handle = 'smokies_live' where id = auth.uid(); raise notice 'FAIL took the username smokies_live';
exception when others then raise notice 'ok   usernames pretending to be Smokies Live are refused'; end $$;
do $$ begin update public.profiles set name = 'Smokies Live Moderator' where id = auth.uid(); raise notice 'FAIL took the name Smokies Live Moderator';
exception when others then raise notice 'ok   names pretending to be a moderator are refused'; end $$;
update public.profiles set handle = 'neighbor_bob', name = 'Bob' where id = auth.uid();
select case when handle = 'neighbor_bob' then 'ok   ' else 'FAIL ' end || 'normal usernames still work' from public.profiles where id = auth.uid();

-- 8. spam limits
do $$ declare i int; begin
  for i in 1..31 loop insert into public.posts (caption) values ('flood ' || i); end loop;
  raise notice 'FAIL 31 posts in an hour were allowed';
exception when others then raise notice 'ok   flooding posts stops at 30 an hour'; end $$;

-- 9. throwaway accounts can't hide posts
select id as gpost from public.posts where caption = 'grandkids' \gset
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
insert into public.reports (kind, post_id, reason) values ('post', :'gpost', 'x');
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
insert into public.reports (kind, post_id, reason) values ('post', :'gpost', 'x');
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.reports (kind, post_id, reason) values ('post', :'gpost', 'x');
reset role;
select case when not hidden then 'ok   ' else 'FAIL ' end || '2 brand-new accounts + 1 more can''t hide a post' from public.posts where id = :'gpost';
set role authenticated;
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
insert into public.reports (kind, post_id, reason) values ('post', :'gpost', 'x');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.reports (kind, post_id, reason) values ('post', :'gpost', 'x');
reset role;
select case when hidden then 'ok   ' else 'FAIL ' end || '3 established accounts still hide it' from public.posts where id = :'gpost';
select case when count(*) = 5 then 'ok   ' else 'FAIL ' end || 'every report still reaches the moderator' from public.reports where post_id = :'gpost';

-- 10. likes and comments on posts you can't see
set role authenticated;
reset role; select id as fpost from public.posts where caption = 'friends only news' \gset
select set_config('my.fpost', :'fpost', false) \g /dev/null
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
do $$ begin insert into public.comments (post_id, body) values (current_setting('my.fpost')::uuid, 'hi'); raise notice 'FAIL commented on a friends-only post they can''t see';
exception when others then raise notice 'ok   can''t comment on a friends-only post you can''t see'; end $$;
do $$ begin insert into public.likes (post_id) values (current_setting('my.fpost')::uuid); raise notice 'FAIL liked a friends-only post they can''t see';
exception when others then raise notice 'ok   can''t like a friends-only post you can''t see'; end $$;
reset role;
