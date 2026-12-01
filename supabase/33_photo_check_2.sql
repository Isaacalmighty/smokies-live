-- Smokies Live update 33, part 2 of 2: the nudity check for photos and videos.
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run.
-- Safe to run again. If Supabase shows "Potential issues detected", press "Run without RLS".
-- It uses the same GitHub key as the feeds (saved in Vault as github_feeds_token) to start the
-- server check within about a minute of each new upload. Without the key it still runs every
-- 10 minutes or so on GitHub's own timer.

-- the server check reports back: [{bucket, name, verdict, detail}]. Returns the files to delete.
create or replace function public.photo_check_done(results jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; b text; n text; v text; who uuid; strikes int; drop_list jsonb := '[]'::jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(results, '[]'::jsonb)) loop
    b := r ->> 'bucket'; n := r ->> 'name'; v := r ->> 'verdict';
    if b is null or n is null or not (b = any(public.checked_buckets())) or v not in ('ok', 'blocked', 'gone', 'error') then continue; end if;
    who := public.file_owner(b, n);
    insert into public.media_checks as c (bucket, name, owner, verdict, detail, checked_at)
      values (b, n, who, v, r -> 'detail', now())
      on conflict (bucket, name) do update set
        verdict = excluded.verdict, detail = excluded.detail, checked_at = now(), owner = coalesce(excluded.owner, c.owner),
        tries = case when excluded.verdict = 'error' and c.verdict = 'error' then c.tries + 1 else 1 end;
    if v = 'blocked' then
      begin perform public.unlink_file(b, n); exception when others then raise warning 'unlink %', sqlerrm; end;  -- the file still goes
      drop_list := drop_list || jsonb_build_object('bucket', b, 'name', n);
      if who is not null then
        strikes := (select count(*) from public.media_checks where owner = who and verdict = 'blocked' and checked_at > now() - interval '30 days');
        if strikes >= 3 then
          insert into public.upload_pauses (user_id, reason) values (who, 'photo check: ' || strikes || ' in 30 days') on conflict (user_id) do nothing;
        end if;
        perform public.photo_check_note(who, 'Automatic photo check removed ' || strikes || ' nude photo' || case when strikes = 1 then '' else 's' end
          || ' or videos from this account in the last 30 days' || case when strikes >= 3 then '. Their uploads are paused until you look (Dismiss turns them back on).' else '.' end);
      end if;
    end if;
  end loop;
  return drop_list;
end $$;

-- the phone check stopped an upload: count it, and tell moderators at 3 and 10 in a day
create or replace function public.photo_check_blocked(what text default 'photo') returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); today int;
begin
  if me is null then return; end if;
  today := (select count(*) from public.media_tries where user_id = me and at > now() - interval '1 day');
  if today >= 30 then return; end if;
  insert into public.media_tries (user_id, what) values (me, left(coalesce(what, 'photo'), 10));
  if today + 1 in (3, 10) then
    perform public.photo_check_note(me, 'The phone photo check stopped ' || (today + 1) || ' nude photo or video uploads from this account today.');
  end if;
end $$;

-- uploads paused (3 server catches) or banned: storage refuses new files and replacements
create or replace function public.uploads_paused() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.upload_pauses where user_id = auth.uid()) then return true; end if;
  begin return public.is_banned(auth.uid()); exception when undefined_function then return false; end;
end $$;
drop policy if exists "no uploads while paused" on storage.objects;
create policy "no uploads while paused" on storage.objects as restrictive for insert to authenticated
  with check (not public.uploads_paused());
drop policy if exists "no replacing while paused" on storage.objects;
create policy "no replacing while paused" on storage.objects as restrictive for update to authenticated
  using (not public.uploads_paused());

-- a moderator pressing Dismiss (or Undo) on the person's card turns uploads back on and forgives the strikes
create or replace function public.photo_check_forgive() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'user' and new.status = 'dismissed' and old.status is distinct from 'dismissed' and new.target_user is not null then
    delete from public.upload_pauses where user_id = new.target_user;
    update public.media_checks set verdict = 'forgiven' where owner = new.target_user and verdict = 'blocked';
  end if;
  return new;
end $$;
drop trigger if exists photo_check_forgive on public.reports;
create trigger photo_check_forgive after update of status on public.reports for each row execute function public.photo_check_forgive();

revoke all on function public.photo_check_done(jsonb), public.photo_check_forgive() from public, anon, authenticated;
revoke all on function public.photo_check_blocked(text) from public, anon;
grant execute on function public.photo_check_blocked(text) to authenticated;
grant execute on function public.uploads_paused() to authenticated;
do $$ begin
  grant execute on function public.photo_check_todo(int), public.photo_check_done(jsonb) to service_role;
exception when undefined_object then null; end $$;

-- start the server check soon after a new upload (at most every 90 seconds)
do $$ begin create extension if not exists pg_cron; create extension if not exists pg_net; exception when others then raise notice 'pg_cron/pg_net: %', sqlerrm; end $$;
create table if not exists public.photo_check_kick (id int primary key default 1 check (id = 1), at timestamptz);
alter table public.photo_check_kick enable row level security;
revoke all on public.photo_check_kick from anon, authenticated;
create or replace function public.kick_photo_check() returns text
language plpgsql security definer set search_path = public as $$
declare tok text; last timestamptz;
begin
  if not exists (select 1 from public.photo_check_todo(1)) then return 'nothing new'; end if;
  select at into last from public.photo_check_kick where id = 1;
  if last > now() - interval '90 seconds' then return 'already started'; end if;
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_feeds_token' limit 1;
  if tok is null then return 'no key'; end if;
  insert into public.photo_check_kick (id, at) values (1, now()) on conflict (id) do update set at = now();
  perform net.http_post(
    url := 'https://api.github.com/repos/Isaacalmighty/smokies-live/actions/workflows/photo-check.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Accept', 'application/vnd.github+json',
                                  'X-GitHub-Api-Version', '2022-11-28', 'User-Agent', 'smokies-live-db', 'Content-Type', 'application/json'),
    body := '{"ref":"main"}'::jsonb, timeout_milliseconds := 20000);
  return 'started';
end $$;
revoke all on function public.kick_photo_check() from public, anon, authenticated;
do $$ begin perform cron.unschedule('smokies-photo-check'); exception when others then null; end $$;
select cron.schedule('smokies-photo-check', '* * * * *', $job$ select public.kick_photo_check() $job$);

select case when exists (select 1 from vault.decrypted_secrets where name = 'github_feeds_token')
  then 'All set: new photos and videos get checked within about a minute'
  else 'Saved. Add the GitHub key in Vault as github_feeds_token so checks start within a minute (until then, about every 10 minutes)' end as result;
