-- Smokies Live: why aren't notifications arriving? (read-only check, plus one test notification to you)
-- Supabase > SQL Editor > New query, paste all of this, press Run. Safe to run any time.
-- It shows 4 small tables (use the Results tab arrows to see each), then sends "Test from Smokies Live"
-- to the phones/browsers of the app's moderators (you).

-- 1. Every phone and browser that signed up for notifications, and whose account it belongs to.
--    "account" empty = notifications are on, but that phone/browser isn't linked to a signed-in account,
--    so it only gets weather warnings (sign in on it, then turn notifications off and on once).
select coalesce(p.handle, '(not signed in)') as account, d.platform, d.topics as switched_off_or_on,
       to_char(d.seen_at at time zone 'America/New_York', 'Mon DD HH12:MI AM') as last_seen
from public.devices d left join public.profiles p on p.id = d.user_id
order by d.seen_at desc limit 30;

-- 2. Notifications made in the last 3 days, by kind: made, sent to phones, still waiting (quiet hours).
select kind, count(*) as made, count(pushed_at) as sent_to_phones, count(*) - count(pushed_at) as not_sent,
       to_char(max(created_at) at time zone 'America/New_York', 'Mon DD HH12:MI AM') as newest
from public.notifications where created_at > now() - interval '3 days' group by kind order by made desc;

-- 3. Did the database manage to reach the send-push function? (200 = yes)
select status_code, count(*) as calls, left(max(content::text), 120) as sample
from net._http_response where created > now() - interval '1 day' group by status_code order by calls desc;

-- 4. Send yourself a test (every moderator's devices). You should feel it within a few seconds.
insert into public.notifications (user_id, kind, ref, text)
select m.user_id, 'event_soon', 'test', 'Test from Smokies Live' from public.moderators m;
select case when count(*) = 0 then 'No moderator found: run the moderator line from update 20 first'
            else 'Test sent to ' || count(*) || ' moderator(s). It says "Tomorrow: Test from Smokies Live".' end as result
from public.moderators;
