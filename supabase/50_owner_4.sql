-- Smokies Live update 50, part 4 of 4: are the background jobs healthy?
-- Reads the timer list (pg_cron) and when each job last ran, plus the news and photo checkers.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.

create or replace function public.owner_health() returns jsonb
language plpgsql stable security definer set search_path = public, storage as $$
declare out jsonb := '{}'; part jsonb; n bigint; t timestamptz;
begin
  if not public.is_moderator() then raise exception 'Only the owner can open this page'; end if;

  -- every timed job: when it last ran, whether that worked, and how many runs failed in the last day
  begin
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
          'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
          'last_at', r.start_time, 'last_ok', r.status = 'succeeded',
          'last_note', left(case when r.status = 'succeeded' then null else r.return_message end, 160),
          'runs_24h', coalesce(s.runs, 0), 'fails_24h', coalesce(s.fails, 0)) order by j.jobname), '[]')
        from cron.job j
        left join lateral (select d.status, d.return_message, d.start_time from cron.job_run_details d
                            where d.jobid = j.jobid order by d.start_time desc limit 1) r on true
        left join lateral (select count(*) runs, count(*) filter (where d.status = 'failed') fails
                             from cron.job_run_details d
                            where d.jobid = j.jobid and d.start_time > now() - interval '1 day') s on true $q$
      into part;
    out := out || jsonb_build_object('jobs', part);
  exception when others then out := out || jsonb_build_object('jobs', null, 'jobs_note', left(sqlerrm, 120));
  end;

  -- news collector: newest story it saved, and stories older than the 7-day rule
  begin
    execute $q$ select max(created_at) from public.news_items $q$ into t;
    execute $q$ select count(*) from public.news_items where published < now() - interval '8 days' $q$ into n;
    out := out || jsonb_build_object('news_last', t, 'news_overdue', n);
  exception when others then null; end;

  -- photo check: last file it looked at, files waiting, and photos it stopped this month
  begin
    execute $q$ select max(checked_at) from public.media_checks $q$ into t;
    execute $q$ select count(*) from public.photo_check_todo(200) $q$ into n;
    out := out || jsonb_build_object('photo_last', t, 'photo_waiting', n);
    execute $q$ select count(*) from public.media_checks where verdict = 'blocked' and checked_at > now() - interval '30 days' $q$ into n;
    out := out || jsonb_build_object('photo_blocked_30d', n);
  exception when others then null; end;

  -- reports waiting for a moderator
  begin
    execute $q$ select count(distinct (kind, target_id)) from public.reports where status = 'open' $q$ into n;
    out := out || jsonb_build_object('reports_open', n);
  exception when others then null; end;

  -- phones and browsers signed up for notifications
  begin
    execute $q$ select count(*) from public.devices $q$ into n;
    out := out || jsonb_build_object('push_devices', n);
  exception when others then null; end;

  return out;
end $$;
revoke all on function public.owner_health() from public, anon;

-- the app may call the page and the daily count; the database decides who sees the page
grant execute on function public.owner_report() to authenticated;
grant execute on function public.owner_health() to authenticated;

select 'All done. Open the app, then Profile > More > Owner dashboard' as done;
