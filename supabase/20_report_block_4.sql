-- Smokies Live update 20, part 4 of 4: report and block (the moderator's tools).
-- Run parts 1 to 3 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".

------------------------------------------------------------------------------------------------
-- 4. THE MODERATOR'S TOOLS (each one checks that you are a moderator)
------------------------------------------------------------------------------------------------
-- am I a moderator, and how many things are waiting?
create or replace function public.mod_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_moderator() then jsonb_build_object('mod', false)
    else jsonb_build_object('mod', true, 'open', (select count(distinct (kind, target_id)) from public.reports where status = 'open')) end;
$$;

-- reports, one card per reported thing, newest first
create or replace function public.mod_reports(which text default 'open') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not public.is_moderator() then raise exception 'Only moderators can see reports'; end if;
  out := (
  with r as (
    select *, kind || ':' || target_id as k from public.reports
    where case when which = 'open' then status = 'open' else status <> 'open' and handled_at > now() - interval '30 days' end
  ), g as (
    select k, min(kind) as kind, min(target_id) as id,
      count(distinct user_id) as people, max(created_at) as last_at, max(status) as status,
      (array_agg(snapshot order by created_at desc))[1] as snapshot,
      (array_agg(target_user order by created_at desc))[1] as target_user,
      jsonb_agg(distinct reason) as reasons
    from r group by k
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', g.k, 'kind', g.kind, 'id', g.id, 'people', g.people, 'last_at', g.last_at, 'status', g.status,
      'snapshot', g.snapshot, 'reasons', g.reasons, 'user', g.target_user,
      'banned', public.is_banned(g.target_user),
      'user_reports', (select count(distinct x.id) from public.reports x where x.target_user = g.target_user),
      'gone', case g.kind when 'post' then not exists (select 1 from public.posts where id::text = g.id)
                          when 'comment' then not exists (select 1 from public.comments where id::text = g.id)
                          when 'message' then not exists (select 1 from public.dm_messages where id::text = g.id)
                          else not exists (select 1 from public.profiles where id::text = g.id) end,
      'hidden', case g.kind when 'post' then coalesce((select hidden from public.posts where id::text = g.id), false)
                            when 'comment' then coalesce((select hidden from public.comments where id::text = g.id), false)
                            else false end
    ) order by g.last_at desc), '[]'::jsonb) from g);
  return out;
end $$;

-- act on a reported thing: 'remove' it, 'ban' the person (hides everything they made), 'dismiss'
-- (looks fine: shows it again if it was auto-hidden), or 'restore' (undo a remove or ban)
create or replace function public.mod_act(p_kind text, p_id text, p_action text) returns text
language plpgsql security definer set search_path = public as $$
declare who uuid; was_ban boolean;
begin
  if not public.is_moderator() then raise exception 'Only moderators can do that'; end if;
  if p_kind not in ('post', 'comment', 'message', 'user') or p_action not in ('remove', 'ban', 'dismiss', 'restore') then raise exception 'Unknown action'; end if;
  who := (select target_user from public.reports where kind = p_kind and target_id = p_id order by created_at desc limit 1);
  if who is null then raise exception 'Nothing was reported there'; end if;
  was_ban := exists (select 1 from public.reports where kind = p_kind and target_id = p_id and action = 'ban');

  -- record the decision first (deleting a message clears its link in the report)
  update public.reports set status = case when p_action in ('dismiss', 'restore') then 'dismissed' else 'removed' end,
    action = p_action, handled_at = now() where kind = p_kind and target_id = p_id;

  if p_action = 'remove' then
    if p_kind = 'post' then update public.posts set hidden = true where id::text = p_id;
    elsif p_kind = 'comment' then update public.comments set hidden = true where id::text = p_id;
    elsif p_kind = 'message' then delete from public.dm_messages where id::text = p_id;
    else insert into public.bans (user_id, reason) values (who, 'account removed by moderator') on conflict do nothing; end if;
  elsif p_action = 'ban' then
    insert into public.bans (user_id, reason) values (who, 'banned by moderator') on conflict do nothing;
    if p_kind = 'post' then update public.posts set hidden = true where id::text = p_id; end if;
    if p_kind = 'comment' then update public.comments set hidden = true where id::text = p_id; end if;
    if p_kind = 'message' then delete from public.dm_messages where id::text = p_id; end if;
    -- everything else reported about this person is handled too
    update public.reports set status = 'removed', action = 'ban', handled_at = now() where target_user = who and status = 'open';
  else -- dismiss (looks fine) or restore (undo): show it again, and lift a ban made from this card
    if p_kind = 'post' then update public.posts set hidden = false where id::text = p_id; end if;
    if p_kind = 'comment' then update public.comments set hidden = false where id::text = p_id; end if;
    if p_action = 'restore' and (p_kind = 'user' or was_ban) then delete from public.bans where user_id = who; end if;
  end if;
  return 'ok';
end $$;

revoke all on function public.mod_status() from public, anon;
revoke all on function public.mod_reports(text) from public, anon;
revoke all on function public.mod_act(text, text, text) from public, anon;
grant execute on function public.mod_status() to authenticated;
grant execute on function public.mod_reports(text) to authenticated;
grant execute on function public.mod_act(text, text, text) to authenticated;

-- moderators can open the private family photo or video that was reported (and nothing else)
drop policy if exists "moderators see reported group photos" on storage.objects;
create policy "moderators see reported group photos" on storage.objects for select to authenticated using (
  bucket_id = 'group-photos' and public.is_moderator() and exists (select 1 from public.reports r
    where r.snapshot->>'image_url' = 'gp:' || name or r.snapshot->>'video_url' = 'gp:' || name));

-- and the reported photo or video in a private message (chat photos, update 17 chat snaps)
drop policy if exists "moderators see reported chat photos" on storage.objects;
create policy "moderators see reported chat photos" on storage.objects for select to authenticated using (
  bucket_id = 'chat-media' and public.is_moderator() and exists (select 1 from public.reports r where r.snapshot->>'media_path' = name));
