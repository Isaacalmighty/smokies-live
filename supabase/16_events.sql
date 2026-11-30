-- Smokies Live update 16: events calendar, "I'm going".
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- Works on its own. When friends (update 10) is there too, friends show up in "who's going" as well as family.
--
-- How it works: tap "I'm going" on an event and it's saved to your account. Everyone sees how many
-- people are going. Names are shown only to people who know you: your friends and the people in your
-- family groups. Nobody else can see which events you picked.

create table if not exists public.event_going (
  event_id text not null check (char_length(event_id) between 1 and 80),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  title text check (char_length(title) <= 200),    -- a copy, so "My plans" still reads right after the event leaves the calendar
  starts date,
  place text check (char_length(place) <= 120),
  link text check (char_length(link) <= 500),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index if not exists event_going_user_idx on public.event_going (user_id, starts);

alter table public.event_going enable row level security;
drop policy if exists "see your own plans" on public.event_going;
create policy "see your own plans" on public.event_going for select using (auth.uid() = user_id);
drop policy if exists "say you're going" on public.event_going;
create policy "say you're going" on public.event_going for insert with check (auth.uid() = user_id);
drop policy if exists "change your mind" on public.event_going;
create policy "change your mind" on public.event_going for delete using (auth.uid() = user_id);
revoke all on public.event_going from anon, authenticated;
grant select, insert, delete on public.event_going to authenticated;

-- do two people know each other? same family group, or friends (once update 10 is there)
create or replace function public.knows_person(x uuid, y uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if x is null or y is null or x = y then return false; end if;
  if to_regprocedure('public.blocked_between(uuid,uuid)') is not null then
    if public.blocked_between(x, y) then return false; end if;
  end if;
  if exists (select 1 from public.group_members m1 join public.group_members m2 on m2.group_id = m1.group_id
             where m1.user_id = x and m2.user_id = y) then return true; end if;
  if to_regprocedure('public.are_friends(uuid,uuid)') is not null then
    return coalesce(public.are_friends(x, y), false);
  end if;
  return false;
end $$;
revoke all on function public.knows_person(uuid, uuid) from public, anon, authenticated;

-- for a list of events: how many are going, whether you are, and the people you know who are
create or replace function public.event_people(ids text[])
returns table (event_id text, going int, me boolean, people jsonb)
language sql stable security definer set search_path = public as $$
  select g.event_id,
    count(*)::int as going,
    coalesce(bool_or(g.user_id = auth.uid()), false) as me,
    coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.name, ''), p.handle), 'avatar', p.avatar_url)
      order by g.created_at) filter (where public.knows_person(auth.uid(), g.user_id)), '[]'::jsonb) as people
  from public.event_going g join public.profiles p on p.id = g.user_id
  where g.event_id = any(ids[1:200])
  group by g.event_id;
$$;
grant execute on function public.event_people(text[]) to anon, authenticated;

-- plans more than a year old are cleared out so the table stays small
delete from public.event_going where starts < current_date - 365;
