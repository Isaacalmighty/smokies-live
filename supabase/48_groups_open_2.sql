-- Smokies Live update 48, part 2 of 2: reporting a public group.
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- A report on a group lands in the moderator Reports page (as a report on the group's owner,
-- naming the group). When 3 different people (accounts at least 2 days old) report the same
-- group, it hides itself until a moderator looks. Approve on the Groups page brings it back.

create table if not exists public.group_reports (
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.group_reports enable row level security;
revoke all on public.group_reports from anon, authenticated;

create or replace function public.report_group(gid uuid, why text) returns text
language plpgsql security definer set search_path = public as $$
declare g public.groups; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if public.is_banned(auth.uid()) then raise exception 'Your account can''t do that'; end if;
  select * into g from public.groups where id = gid and visibility = 'public';
  if g.id is null then raise exception 'That group isn''t available'; end if;
  if g.created_by = auth.uid() then raise exception 'That''s your own group'; end if;
  if (select count(*) from public.group_reports where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That is a lot of reports for one day. Thanks for looking out.';
  end if;
  insert into public.group_reports (group_id, user_id, reason) values (gid, auth.uid(), left(why, 200))
    on conflict (group_id, user_id) do nothing;
  if not found then return 'already'; end if;
  insert into public.reports (user_id, kind, target_user, reason)
    values (auth.uid(), 'user', g.created_by, left(format('Group "%s" (%s): %s', g.name, g.id, why), 400));
  select count(*) into n from public.group_reports r join auth.users u on u.id = r.user_id
    where r.group_id = gid and u.created_at < now() - interval '2 days';
  if n >= 3 and g.status = 'live' then
    update public.groups set status = 'hidden', note = 'Hidden after reports. A moderator will take a look.' where id = gid;
    return 'hidden';
  end if;
  return 'sent';
end $$;
revoke all on function public.report_group(uuid, text) from public, anon;
grant execute on function public.report_group(uuid, text) to authenticated;

-- moderators: bringing a group back clears its reports, so it doesn't hide again on the next one
create or replace function public.review_group(gid uuid, new_status text, why text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Only moderators can do that'; end if;
  if new_status not in ('live', 'pending', 'hidden') then raise exception 'Unknown status'; end if;
  update public.groups set status = new_status, note = case when new_status = 'live' then null else left(why, 200) end
  where id = gid and visibility = 'public';
  if new_status = 'live' then delete from public.group_reports where group_id = gid; end if;
end $$;
revoke all on function public.review_group(uuid, text, text) from public, anon;
grant execute on function public.review_group(uuid, text, text) to authenticated;

select 'All done. Anyone can start a public group now.' as result;
