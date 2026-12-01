\set ON_ERROR_STOP off
-- Notifications that bring people back (update 21). Run after the update 5 setup in README.md plus
-- 10_friends, 16_events and 20_report_block_1..4, then 21_notify_1..3 and this file.
-- Every line prints ok or FAIL; the last line says how many failed.
create temp table r (t text, ok boolean); grant all on r to public;
insert into auth.users values ('11111111-1111-1111-1111-111111111111','isaac@x'),('22222222-2222-2222-2222-222222222222','mom@x'),
 ('33333333-3333-3333-3333-333333333333','troll@x'),('44444444-4444-4444-4444-444444444444','amy@x'),('55555555-5555-5555-5555-555555555555','jo@x') on conflict do nothing;
update public.profiles set handle = split_part(u.email, '@', 1) from auth.users u where u.id = profiles.id;
-- quiet hours: 11 PM and 6 AM Eastern are quiet for likes, noon is not; messages are never held
insert into r select 'quiet 11pm like', public.quiet_now('like', '2026-12-01 04:00+00');
insert into r select 'quiet 6am like', public.quiet_now('like', '2026-12-01 11:30+00');
insert into r select 'not quiet noon like', not public.quiet_now('like', '2026-12-01 17:00+00');
insert into r select 'dm never quiet', not public.quiet_now('dm', '2026-12-01 04:00+00');
insert into r select 'summer 10pm EDT quiet', public.quiet_now('friend_post', '2026-07-01 02:30+00');
-- the rest runs as if it were daytime
create or replace function public.quiet_now(k text, at timestamptz default now()) returns boolean language sql stable as $$ select false $$;

-- friends: isaac-mom, isaac-amy, isaac-jo. troll is a stranger.
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222'; select public.add_friend('11111111-1111-1111-1111-111111111111');
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444'; select public.add_friend('11111111-1111-1111-1111-111111111111');
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555'; select public.add_friend('11111111-1111-1111-1111-111111111111');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.add_friend('22222222-2222-2222-2222-222222222222'), public.add_friend('44444444-4444-4444-4444-444444444444'), public.add_friend('55555555-5555-5555-5555-555555555555');
reset role; delete from public.notifications; delete from net.calls;

-- friend posts
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.posts (caption) values ('isaac sunset');
insert into public.posts (caption, friends_only) values ('isaac friends only', true);
insert into public.posts (caption, tag) values ('pothole', 'R:road');
insert into public.posts (caption, tag) values ('story', 'story');
reset role;
insert into r select 'friend post reaches 3 friends once each (6 h rule)', (select count(*) from public.notifications where kind = 'friend_post') = 3;
insert into r select 'reports and stories do not notify', not exists (select 1 from public.notifications where text in ('pothole', 'story'));
insert into r select 'troll (stranger) gets nothing', not exists (select 1 from public.notifications where user_id = '33333333-3333-3333-3333-333333333333');
insert into r select 'each friend post pushed', (select count(*) from net.calls) = 3;
select id as pid from public.posts where caption = 'isaac sunset' \gset

-- likes: one line, counts people not taps, only first buzzes
delete from net.calls;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222'; insert into public.likes (post_id) values (:'pid');
delete from public.likes where user_id = auth.uid(); insert into public.likes (post_id) values (:'pid');
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444'; insert into public.likes (post_id) values (:'pid');
reset role;
insert into r select 'two likers, one line, n=2', (select n from public.notifications where kind = 'like') = 2 and (select count(*) from public.notifications where kind = 'like') = 1;
insert into r select 'like buzzed once', (select count(*) from net.calls) = 1;
-- after reading, mom unliking and liking again does not buzz again (same thing within a day)
update public.notifications set read_at = now() where kind = 'like';
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
delete from public.likes where user_id = auth.uid(); insert into public.likes (post_id) values (:'pid'); reset role;
insert into r select 'like/unlike loop does not re-notify', (select count(*) from public.notifications where kind = 'like') = 1;

-- comments fold, and a comment flood is stopped
delete from net.calls;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.comments (post_id, body) values (:'pid', 'c1'); insert into public.comments (post_id, body) values (:'pid', 'c2');
insert into public.comments (post_id, body) values (:'pid', 'c3'); insert into public.comments (post_id, body) values (:'pid', 'c4');
insert into public.comments (post_id, body) values (:'pid', 'c5'); insert into public.comments (post_id, body) values (:'pid', 'c6');
insert into public.comments (post_id, body) values (:'pid', 'c7'); insert into public.comments (post_id, body) values (:'pid', 'c8');
insert into public.comments (post_id, body) values (:'pid', 'c9 (refused)');
reset role;
insert into r select '9th comment in a minute refused', (select count(*) from public.comments where user_id = '33333333-3333-3333-3333-333333333333') = 8;
insert into r select '8 comments = 1 line, 1 buzz', (select count(*) from public.notifications where kind = 'comment') = 1 and (select count(*) from net.calls) = 1;
insert into r select 'line shows newest words, n stays 1 (same person)', (select text = 'c8' and n = 1 from public.notifications where kind = 'comment');

-- blocks: isaac blocks troll; troll's like and comment notify nobody, old ones vanish
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.blocks (blocker, blocked) values (auth.uid(), '33333333-3333-3333-3333-333333333333'); reset role;
delete from public.comments where user_id = '33333333-3333-3333-3333-333333333333';
insert into public.likes (post_id, user_id) values (:'pid', '33333333-3333-3333-3333-333333333333');
insert into public.comments (post_id, user_id, body) values (:'pid', '33333333-3333-3333-3333-333333333333', 'after block');
insert into r select 'blocked person notifies nothing', not exists (select 1 from public.notifications where actor = '33333333-3333-3333-3333-333333333333' or '33333333-3333-3333-3333-333333333333' = any(actors));
-- direct insert by the app is refused (only the database writes notifications)
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.notifications (user_id, actor, kind, text) values ('22222222-2222-2222-2222-222222222222', auth.uid(), 'comment', 'fake');
select public.notify_fold('22222222-2222-2222-2222-222222222222', auth.uid(), 'comment', null, 'fake');
select public.push_now(1);
select public.event_reminders();
reset role;
insert into r select 'app cannot write notifications or call helpers', not exists (select 1 from public.notifications where text = 'fake');

-- banned account reaches nobody
insert into public.bans (user_id) values ('55555555-5555-5555-5555-555555555555');
insert into public.posts (user_id, caption) values ('55555555-5555-5555-5555-555555555555', 'banned post');
insert into public.likes (post_id, user_id) values (:'pid', '55555555-5555-5555-5555-555555555555');
insert into r select 'banned account notifies nobody', not exists (select 1 from public.notifications where actor = '55555555-5555-5555-5555-555555555555' and created_at > now() - interval '1 minute' and kind <> 'friend_accept' and kind <> 'friend_post');
delete from public.bans;

-- rate limit: 20 an hour from one person to you
delete from public.notifications;
insert into public.notifications (user_id, actor, kind, text) select '11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444', 'comment', 'x' || g from generate_series(1, 30) g;
insert into r select 'at most 20 an hour from one person', (select count(*) from public.notifications) = 20;
delete from public.notifications;

-- events: amy goes to Fall Festival; isaac (friend) hears, mom (not amy's friend) does not, troll does not
delete from net.calls;
set role authenticated;
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
insert into public.event_going (event_id, title, starts) values ('fall-fest', 'Fall Festival', current_date + 3);
insert into public.event_going (event_id, title, starts) values ('old-show', 'Old show', current_date - 3);
reset role;
insert into r select 'friend hears amy is going', exists (select 1 from public.notifications where user_id = '11111111-1111-1111-1111-111111111111' and kind = 'event_friends' and ref = 'fall-fest' and text = 'Fall Festival');
insert into r select 'non-friends hear nothing', (select count(*) from public.notifications where kind = 'event_friends') = 1;
insert into r select 'past events notify nobody', not exists (select 1 from public.notifications where ref = 'old-show');
-- jo and mom go too (both isaac's friends) -> one line, n=3, buzzes again at 3
set role authenticated;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555'; insert into public.event_going (event_id, title, starts) values ('fall-fest', 'Fall Festival', current_date + 3);
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222'; insert into public.event_going (event_id, title, starts) values ('fall-fest', 'Fall Festival', current_date + 3);
reset role;
insert into r select '3 friends going = one line n=3', (select n from public.notifications where user_id = '11111111-1111-1111-1111-111111111111' and ref = 'fall-fest') = 3;
insert into r select 'buzz at 1 and again at 3', (select count(*) from net.calls where body->>'notification_id' = (select id::text from public.notifications where user_id = '11111111-1111-1111-1111-111111111111' and ref = 'fall-fest')) = 2;
-- reminders the day before, once
update public.event_going set starts = (now() at time zone 'America/New_York')::date + 1 where event_id = 'fall-fest';
select public.event_reminders(); select public.event_reminders();
insert into r select 'reminder once per goer', (select count(*) from public.notifications where kind = 'event_soon') = 3;

-- shared phone: signing out forgets whose phone it is; nobody can forget someone else's
insert into public.devices (token, platform, user_id) values ('tok-isaac-phone-000000000', 'android', '11111111-1111-1111-1111-111111111111');
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333'; select public.forget_device('tok-isaac-phone-000000000');
reset role; insert into r select 'stranger cannot forget my phone', (select user_id from public.devices where token = 'tok-isaac-phone-000000000') is not null;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111'; select public.forget_device('tok-isaac-phone-000000000');
reset role; insert into r select 'sign out forgets my phone', (select user_id from public.devices where token = 'tok-isaac-phone-000000000') is null;

select case when ok then 'ok   ' else 'FAIL ' end || t from r;
select count(*) filter (where not ok or ok is null) || ' failed of ' || count(*) as result from r;
