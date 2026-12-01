-- Smokies Live update 21, part 3 of 3: friends going to events, event reminders, and shared phones.
-- Run parts 1 and 2 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".

-- Someone taps "I'm going": the people who already see their name on that event (their friends and
-- family group members, never people they blocked) hear "Sam is going to Fall Festival". More friends
-- join the same line, and it buzzes once more at 3 ("Sam and 2 other friends are going").
-- Nobody else learns who is going. Past events don't notify anyone.
create or replace function public.notify_event_going() returns trigger
language plpgsql security definer set search_path = public as $$
declare p uuid; today date := (now() at time zone 'America/New_York')::date;
begin
  if new.starts is not null and new.starts < today then return new; end if;
  if new.starts > today + 120 then return new; end if;
  for p in
    select distinct x from (
      select case when f.a = new.user_id then f.b else f.a end as x from public.friendships f
        where f.status = 'friends' and (f.a = new.user_id or f.b = new.user_id)
      union
      select m2.user_id from public.group_members m1 join public.group_members m2 on m2.group_id = m1.group_id
        where m1.user_id = new.user_id
    ) people
    where x <> new.user_id and public.knows_person(x, new.user_id)
      and not exists (select 1 from public.event_going g where g.event_id = new.event_id and g.user_id = x)
    limit 2000
  loop
    perform public.notify_fold(p, new.user_id, 'event_friends', null, coalesce(new.title, 'an event'), new.event_id);
  end loop;
  return new;
end $$;
drop trigger if exists on_event_going_notify on public.event_going;
create trigger on_event_going_notify after insert on public.event_going for each row execute function public.notify_event_going();

-- The day before an event, everyone going gets "Tomorrow: Fall Festival" (once), at about 5 or 6 PM Eastern.
create or replace function public.event_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare made int;
begin
  insert into public.notifications (user_id, kind, ref, text)
    select g.user_id, 'event_soon', g.event_id, left(coalesce(g.title, 'An event you picked'), 140)
    from public.event_going g
    where g.starts = (now() at time zone 'America/New_York')::date + 1
      and not exists (select 1 from public.notifications n where n.user_id = g.user_id and n.kind = 'event_soon' and n.ref = g.event_id);
  get diagnostics made = row_count;
  return made;
end $$;
revoke all on function public.event_reminders() from public, anon, authenticated;
do $$ begin perform cron.unschedule('smokies-event-reminders'); exception when others then null; end $$;
select cron.schedule('smokies-event-reminders', '0 22 * * *', 'select public.event_reminders()');

-- Signing out on a shared phone or computer: it stops getting that person's messages and likes.
-- (Weather warnings for the home town still come.) Only the signed-in owner of the device can do this.
create or replace function public.forget_device(p_token text) returns void
language sql security definer set search_path = public as $$
  update public.devices set user_id = null where token = p_token and user_id = auth.uid();
$$;
revoke all on function public.forget_device(text) from public, anon;
grant execute on function public.forget_device(text) to authenticated;

select 'All 3 parts done. Notifications update is on.' as result;
