-- Smokies Live update 51: "Today in the Smokies", one short note every morning at about 7:15 AM Eastern
-- (weather near your home town and what's on today). People can turn it off under Notifications.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Needs the newest send-push (7 files, including daily.ts) deployed first or at the same time.

-- The job knocks at 11:15 and 12:15 UTC so daylight saving doesn't matter; send-push only sends
-- during the 7 o'clock hour Eastern, and only once a day.
do $$ begin perform cron.unschedule('smokies-daily'); exception when others then null; end $$;
select cron.schedule('smokies-daily', '15 11,12 * * *', $job$
  select net.http_post(url := 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/send-push',
    headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"daily": true}'::jsonb, timeout_milliseconds := 60000);
$job$);

select 'Done. "Today in the Smokies" goes out tomorrow morning.' as result;
