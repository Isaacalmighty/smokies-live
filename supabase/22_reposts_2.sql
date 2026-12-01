-- Smokies Live update 22, part 2 of 3: replies to comments and @mentions.
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".
--
-- How it stays safe:
--  * A reply must be on the same post as the comment it answers, and you can't reply to someone
--    who blocked you. Replies stay one level deep (like Instagram), so threads stay easy to read.
--  * At most 60 comments an hour per person.
--  * @mentions only notify people who can already see the post: family group posts only reach
--    group members, friends-only posts only reach the author's friends, blocked people never hear.
--  * Only the first 5 people named in one post or comment are notified, and one person can send
--    at most 30 mention notifications an hour. Extra @names stay as plain words.

alter table public.comments add column if not exists parent_id uuid references public.comments on delete cascade;
create index if not exists comments_parent_idx on public.comments (parent_id) where parent_id is not null;

create or replace function public.prep_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare pc public.comments;
begin
  if (select count(*) from public.comments where user_id = new.user_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Slow down a little: you can comment 60 times an hour';
  end if;
  if new.parent_id is not null then
    select * into pc from public.comments where id = new.parent_id;
    if not found or pc.post_id <> new.post_id or pc.hidden or not public.can_see_user(pc.user_id) then
      raise exception 'That comment isn''t there anymore';
    end if;
    if pc.parent_id is not null then new.parent_id := pc.parent_id; end if; -- a reply to a reply joins the same thread
  end if;
  return new;
end $$;
drop trigger if exists on_comment_prep on public.comments;
create trigger on_comment_prep before insert on public.comments for each row execute function public.prep_comment();

-- who an @mention in this post may notify (only people allowed to see the post); first 5 names only
create or replace function public.mention_targets(body text, pid uuid, actor uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with h as (
    select handle from (
      select rtrim(x.m[1], '.') handle, min(x.o) o
      from regexp_matches(lower(coalesce(body, '')), '(?:^|[^a-z0-9_.@])@([a-z0-9._]{2,24})', 'g') with ordinality as x(m, o)
      group by 1) s
    order by o limit 5)
  select pr.id from h join public.profiles pr on pr.handle = h.handle
  join public.posts p on p.id = pid
  where pr.id <> actor and not p.hidden
    and not public.blocked_between(pr.id, actor) and not public.blocked_between(pr.id, p.user_id)
    and not public.is_banned(actor)
    and case when p.group_id is not null then exists (select 1 from public.group_members m where m.group_id = p.group_id and m.user_id = pr.id)
             when p.friends_only then pr.id = p.user_id or public.are_friends(pr.id, p.user_id)
             else true end;
$$;
revoke all on function public.mention_targets(text, uuid, uuid) from public, anon, authenticated;

-- has this person already sent a lot of mention notifications this hour?
create or replace function public.mention_quota_left(actor uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, 30 - (select count(*) from public.notifications where actor = mention_quota_left.actor and kind = 'mention' and created_at > now() - interval '1 hour'))::int;
$$;
revoke all on function public.mention_quota_left(uuid) from public, anon, authenticated;

-- posts: mentions in a new post, and only newly added names when a post is edited.
-- Family group posts already tell every member (and tagged people get "tagged you"), so no extra ping there.
create or replace function public.notify_post_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.group_id is not null or new.hidden or coalesce(new.caption, '') !~ '@' then return new; end if;
  insert into public.notifications (user_id, actor, kind, post_id, text)
    select t, new.user_id, 'mention', new.id, left(new.caption, 140)
    from public.mention_targets(new.caption, new.id, new.user_id) t
    where tg_op = 'INSERT' or not (t in (select public.mention_targets(old.caption, new.id, new.user_id)))
    limit public.mention_quota_left(new.user_id);
  return new;
end $$;
drop trigger if exists on_post_mentions on public.posts;
create trigger on_post_mentions after insert or update of caption on public.posts for each row execute function public.notify_post_mentions();

-- comments: "Sam replied to your comment", and mentions (skipping people already told about this comment)
create or replace function public.notify_comment_x() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid; pauthor uuid;
begin
  select user_id into owner from public.posts where id = new.post_id;
  if new.parent_id is not null then
    select user_id into pauthor from public.comments where id = new.parent_id;
    if pauthor is not null and pauthor <> new.user_id and pauthor is distinct from owner and not public.blocked_between(pauthor, new.user_id) then
      insert into public.notifications (user_id, actor, kind, post_id, text) values (pauthor, new.user_id, 'reply', new.post_id, left(new.body, 140));
    end if;
  end if;
  if new.body ~ '@' then
    insert into public.notifications (user_id, actor, kind, post_id, text)
      select t, new.user_id, 'mention', new.post_id, left(new.body, 140)
      from public.mention_targets(new.body, new.post_id, new.user_id) t
      where t is distinct from owner and t is distinct from pauthor
      limit public.mention_quota_left(new.user_id);
  end if;
  return new;
end $$;
drop trigger if exists on_comment_x_notify on public.comments;
create trigger on_comment_x_notify after insert on public.comments for each row execute function public.notify_comment_x();

-- tapping an @name opens that person's profile: look a handle up (respects blocks through the profile rules)
create or replace function public.profile_by_handle(h text) returns uuid
language sql stable security invoker set search_path = public as $$
  select id from public.profiles where handle = lower(btrim(h, '@ ')) limit 1;
$$;
grant execute on function public.profile_by_handle(text) to anon, authenticated;
