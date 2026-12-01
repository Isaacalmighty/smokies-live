-- Smokies Live update 50, part 3 of 4: the owner page itself (only moderators can open it).
-- Everything here is a count or a size. It never returns names, posts, photos or messages.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.

-- free plan limits (Supabase Free, December 2026): 500 MB database, 1 GB files
create or replace function public.owner_report() returns jsonb
language plpgsql stable security definer set search_path = public, storage as $$
declare
  tz text := 'America/New_York';
  today date := (now() at time zone 'America/New_York')::date;
  out jsonb := jsonb_build_object('at', now(), 'db_limit', 500 * 1048576, 'file_limit', 1024 * 1048576);
  part jsonb;
begin
  if not public.is_moderator() then raise exception 'Only the owner can open this page'; end if;

  -- people
  select jsonb_build_object(
      'total', (select count(*) from profiles),
      'new_7', (select count(*) from auth.users where created_at > now() - interval '7 days'),
      'active_7', (select count(distinct user_id) from owner_active where day > today - 7),
      'active_30', (select count(distinct user_id) from owner_active where day > today - 30),
      'days', (select jsonb_agg(jsonb_build_object('d', d,
          'signups', (select count(*) from auth.users u where (u.created_at at time zone tz)::date = d),
          'members', (select count(*) from owner_active a where a.day = d),
          'visitors', (select coalesce(sum(n), 0) from owner_daily o where o.day = d and o.kind = 'visitor')) order by d)
        from generate_series(0, 29) i, lateral (select today - 29 + i as d) x))
    into part;
  out := out || jsonb_build_object('people', part);

  -- home towns and how people open it (last 30 days)
  out := out || jsonb_build_object(
    'towns', (select coalesce(jsonb_agg(jsonb_build_object('town', town, 'n', n) order by n desc), '[]') from (
      select town, sum(n) n from owner_daily where day > today - 30 and town <> '' group by town order by 2 desc limit 12) t),
    'modes', (select coalesce(jsonb_object_agg(mode, n), '{}') from (
      select mode, sum(n) n from owner_daily where day > today - 30 group by mode) m));

  -- posts per day (counts only)
  select jsonb_agg(jsonb_build_object('d', d,
      'posts', (select count(*) from posts p where (p.created_at at time zone tz)::date = d and coalesce(p.tag, '') !~ '^(story|R:|O:)'),
      'stories', (select count(*) from posts p where (p.created_at at time zone tz)::date = d and p.tag ~ '^story'),
      'reports', (select count(*) from posts p where (p.created_at at time zone tz)::date = d and p.tag ~ '^(R:|O:)'),
      'comments', (select count(*) from comments c where (c.created_at at time zone tz)::date = d)) order by d)
    into part
    from generate_series(0, 29) i, lateral (select today - 29 + i as d) x;
  out := out || jsonb_build_object('posts', part);
  begin -- private messages: only how many, never what
    execute format($q$ select jsonb_agg(n order by d) from (select %L::date - 29 + i d,
      (select count(*) from public.dm_messages m where (m.created_at at time zone %L)::date = %L::date - 29 + i) n
      from generate_series(0, 29) i) x $q$, today, tz, today) into part;
    out := out || jsonb_build_object('messages', part);
  exception when others then null; end;

  -- space used
  select jsonb_build_object(
      'db_bytes', pg_database_size(current_database()),
      'buckets', (select coalesce(jsonb_agg(jsonb_build_object('bucket', b, 'files', f, 'bytes', s) order by s desc), '[]') from (
          select bucket_id b, count(*) f, coalesce(sum((metadata ->> 'size')::bigint), 0) s from storage.objects group by 1) x),
      'big_photos', (select count(*) from storage.objects where metadata ->> 'mimetype' like 'image/%' and (metadata ->> 'size')::bigint > 2097152),
      'tables', (select jsonb_agg(jsonb_build_object('t', relname, 'bytes', sz) order by sz desc) from (
          select c.relname, pg_total_relation_size(c.oid) sz from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where c.relkind = 'r' and s.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
           order by 2 desc limit 6) t),
      'history', (select coalesce(jsonb_agg(jsonb_build_object('d', day, 'db', db_bytes, 'files', file_bytes) order by day), '[]')
          from owner_snapshots where day > today - 90))
    into part;
  out := out || jsonb_build_object('space', part);

  -- the clean-up rules, checked live: anything here means a rule isn't running
  select jsonb_build_object(
      'stories', (select count(*) from posts where tag ~ '^story(:[0-9])?$' and created_at < now() - interval '26 hours'),
      'alerts', (select count(*) from posts p where group_id is null and created_at < now() - interval '2 days'
          and ((tag like 'R:%' and tag not in ('R:lostpet', 'R:foundpet')) or tag like 'O:%')
          and not exists (select 1 from report_votes v where v.post_id = p.id and v.vote = 'still' and v.created_at > now() - interval '1 day')),
      'sightings', (select count(*) from posts where group_id is null and created_at < now() - interval '15 days'
          and (tag like 'W:%' or tag like 'T:%' or tag like 'P:%' or tag in ('R:lostpet', 'R:foundpet'))),
      'long_videos', (select count(*) from posts where (video_meta ->> 'dur') ~ '^[0-9.]+$' and (video_meta ->> 'dur')::numeric > 61))
    into part;
  out := out || jsonb_build_object('overdue', part);

  out := out || public.owner_health(); -- background jobs, in part 4
  return out;
end $$;
revoke all on function public.owner_report() from public, anon;

select 'Part 3 of 4 is done' as done;
