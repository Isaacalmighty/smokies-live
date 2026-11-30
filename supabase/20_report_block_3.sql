-- Smokies Live update 20, part 3 of 4: report and block (reports).
-- Run parts 1 and 2 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".

------------------------------------------------------------------------------------------------
-- 3. REPORTS
------------------------------------------------------------------------------------------------
alter table public.reports add column if not exists kind text not null default 'post';
alter table public.reports add column if not exists comment_id uuid;
alter table public.reports add column if not exists message_id bigint;
alter table public.reports add column if not exists target_user uuid references public.profiles on delete cascade;
alter table public.reports add column if not exists snapshot jsonb;
alter table public.reports add column if not exists status text not null default 'open';
alter table public.reports add column if not exists handled_at timestamptz;
alter table public.reports add column if not exists target_id text;   -- the reported thing's id, kept even if it is deleted
alter table public.reports add column if not exists action text;      -- what the moderator did
update public.reports set target_id = post_id::text where target_id is null and post_id is not null;
alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('post', 'comment', 'message', 'user'));
alter table public.reports drop constraint if exists reports_status_check;
alter table public.reports add constraint reports_status_check check (status in ('open', 'removed', 'dismissed'));
-- keep the report (and its copy of what was said) even if the post, comment or message is deleted
alter table public.reports drop constraint if exists reports_post_id_fkey;
alter table public.reports add constraint reports_post_id_fkey foreign key (post_id) references public.posts on delete set null;
alter table public.reports drop constraint if exists reports_comment_id_fkey;
alter table public.reports add constraint reports_comment_id_fkey foreign key (comment_id) references public.comments on delete set null;
alter table public.reports drop constraint if exists reports_message_id_fkey;
alter table public.reports add constraint reports_message_id_fkey foreign key (message_id) references public.dm_messages on delete set null;
create index if not exists reports_open_idx on public.reports (status, created_at desc);
create index if not exists reports_target_idx on public.reports (kind, target_id);

-- you can only report something you can actually see
drop policy if exists "report as yourself" on public.reports;
create policy "report as yourself" on public.reports for insert to authenticated with check (
  auth.uid() = user_id and status = 'open' and not public.is_banned(auth.uid()) and case kind
    when 'post' then post_id is not null and exists (select 1 from public.posts p where p.id = post_id)
    when 'comment' then comment_id is not null and exists (select 1 from public.comments c where c.id = comment_id)
    when 'message' then message_id is not null and exists (select 1 from public.dm_messages m where m.id = message_id)
    when 'user' then target_user is not null and target_user <> auth.uid()
    else false end);
drop policy if exists "see your reports" on public.reports;
create policy "see your reports" on public.reports for select using (auth.uid() = user_id);
revoke all on public.reports from anon;
grant select, insert on public.reports to authenticated;

-- fill in who is being reported and keep a copy of what was there; skip repeats
create or replace function public.fill_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid; snap jsonb;
begin
  new.status := 'open'; new.handled_at := null; new.action := null;
  if new.kind = 'post' then
    who := (select user_id from public.posts where id = new.post_id);
    snap := (select jsonb_build_object('caption', caption, 'image_url', image_url, 'video_url', video_url, 'place', place_name, 'tag', tag, 'in_group', group_id is not null, 'at', created_at)
      from public.posts where id = new.post_id);
    new.comment_id := null; new.message_id := null;
  elsif new.kind = 'comment' then
    who := (select user_id from public.comments where id = new.comment_id);
    snap := (select jsonb_build_object('body', body, 'on_post', post_id, 'at', created_at) from public.comments where id = new.comment_id);
    new.post_id := null; new.message_id := null;
  elsif new.kind = 'message' then
    who := (select sender from public.dm_messages where id = new.message_id);
    snap := (select jsonb_build_object('body', m.body, 'at', m.created_at)
        || jsonb_strip_nulls(jsonb_build_object('media_path', to_jsonb(m)->>'media_path', 'media_kind', to_jsonb(m)->>'media_kind'))
      from public.dm_messages m where m.id = new.message_id);
    new.post_id := null; new.comment_id := null;
  else
    who := new.target_user; snap := '{}'::jsonb; new.post_id := null; new.comment_id := null; new.message_id := null;
  end if;
  if who is null or who = new.user_id then return null; end if;  -- gone, or reporting yourself: nothing to do
  new.target_user := who;
  new.target_id := coalesce(new.post_id::text, new.comment_id::text, new.message_id::text, who::text);
  new.snapshot := coalesce(snap, '{}'::jsonb) || (select jsonb_build_object('handle', handle, 'name', name, 'avatar_url', avatar_url, 'bio', bio) from public.profiles where id = who);
  new.reason := left(coalesce(nullif(trim(new.reason), ''), 'No reason given'), 300);
  if exists (select 1 from public.reports r where r.user_id = new.user_id and r.status = 'open' and r.kind = new.kind and r.target_id = new.target_id) then
    return null;  -- already reported by you and waiting for review
  end if;
  if (select count(*) from public.reports where user_id = new.user_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'That is a lot of reports for one day. Thank you, we will look at the ones you sent.';
  end if;
  return new;
end $$;
drop trigger if exists fill_report on public.reports;
create trigger fill_report before insert on public.reports for each row execute function public.fill_report();

-- 3 different people reporting the same post or comment hides it until a moderator looks
create or replace function public.auto_hide_reported() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'post' and (select count(distinct user_id) from public.reports where kind = 'post' and post_id = new.post_id and status = 'open') >= 3 then
    update public.posts set hidden = true where id = new.post_id;
  elsif new.kind = 'comment' and (select count(distinct user_id) from public.reports where kind = 'comment' and comment_id = new.comment_id and status = 'open') >= 3 then
    update public.comments set hidden = true where id = new.comment_id;
  end if;
  return new;
end $$;
drop trigger if exists auto_hide_reported on public.reports;
create trigger auto_hide_reported after insert on public.reports for each row execute function public.auto_hide_reported();
