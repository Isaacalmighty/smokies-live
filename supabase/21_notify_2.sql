-- Smokies Live update 21, part 2 of 3: likes and comments fold together, and friends' new posts.
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".

-- Add someone to an unread line ("Sam and 2 others ..."), or start a new line if there isn't one.
-- Only the first line buzzes the phone; more people just update it, so a busy post can't buzz all day.
create or replace function public.notify_fold(who uuid, act uuid, k text, pid uuid, words text, eid text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare x public.notifications;
begin
  if not public.notify_ok(who, act) then return null; end if;
  select * into x from public.notifications where user_id = who and kind = k and read_at is null
    and post_id is not distinct from pid and ref is not distinct from eid and created_at > now() - interval '3 days'
    order by created_at desc limit 1 for update;
  if x.id is null then
    insert into public.notifications (user_id, actor, kind, post_id, ref, text)
      values (who, act, k, pid, eid, left(words, 140)) returning * into x;
    return x.id;
  end if;
  if act = any(coalesce(x.actors, array[x.actor])) then  -- the same person again: no new count, no new buzz
    if k = 'comment' then update public.notifications set text = left(words, 140), created_at = now() where id = x.id; end if;
    return x.id;
  end if;
  update public.notifications set actor = act, actors = (coalesce(x.actors, array[x.actor]) || act)[1:50],
    n = least(x.n + 1, 9999), text = coalesce(left(words, 140), x.text), created_at = now()
    where id = x.id returning * into x;
  -- "3 friends are going": buzz once more when the third friend says yes
  if k = 'event_friends' and x.n = 3 and not public.quiet_now(k) then
    update public.notifications set pushed_at = null where id = x.id;
    perform public.push_now(x.id);
  end if;
  return x.id;
end $$;
revoke all on function public.notify_fold(uuid, uuid, text, uuid, text, text) from public, anon, authenticated;

-- a like: one line per post
create or replace function public.notify_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select user_id into owner from public.posts where id = new.post_id;
  perform public.notify_fold(owner, new.user_id, 'like', new.post_id, null);
  return new;
end $$;
drop trigger if exists on_like_notify on public.likes;
create trigger on_like_notify after insert on public.likes for each row execute function public.notify_like();

-- a comment: one line per post too ("Sam and 2 others commented"), showing the newest words.
-- Before, every comment was its own buzz, so one person could buzz you 30 times in a minute.
create or replace function public.notify_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select user_id into owner from public.posts where id = new.post_id;
  perform public.notify_fold(owner, new.user_id, 'comment', new.post_id, new.body);
  return new;
end $$;
drop trigger if exists on_comment_notify on public.comments;
create trigger on_comment_notify after insert on public.comments for each row execute function public.notify_comment();

-- comments: at most 8 a minute and 120 an hour per person (stops comment floods)
create or replace function public.comment_speed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.comments where user_id = new.user_id and created_at > now() - interval '1 minute') >= 8
     or (select count(*) from public.comments where user_id = new.user_id and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'Slow down a little';
  end if;
  return new;
end $$;
create index if not exists comments_user_idx on public.comments (user_id, created_at desc);
drop trigger if exists comment_speed on public.comments;
create trigger comment_speed before insert on public.comments for each row execute function public.comment_speed();

-- A friend shares a new post (Everyone or Friends only; not family group posts, which already
-- notify, and not stories, reports, sightings or other map notes). Each friend gets one line:
-- "Sam shared a new post". If more friends post before you look, they join the same line quietly.
-- Only friends hear about it, so a "Friends only" caption only ever reaches people who can see it.
create or replace function public.notify_friend_post() returns trigger
language plpgsql security definer set search_path = public as $$
declare f uuid;
begin
  if new.group_id is not null or new.hidden or coalesce(new.tag, '') ~ '(:|^story)' then return new; end if;
  if exists (select 1 from public.bans where user_id = new.user_id) then return new; end if;  -- banned accounts reach nobody
  for f in select case when a = new.user_id then b else a end from public.friendships
           where status = 'friends' and (a = new.user_id or b = new.user_id) limit 2000 loop
    if exists (select 1 from public.notifications where user_id = f and kind = 'friend_post' and read_at is null
               and created_at > now() - interval '12 hours') then
      update public.notifications set actor = new.user_id, actors = (coalesce(actors, array[actor]) || new.user_id)[1:50],
        n = n + 1, post_id = new.id, text = left(coalesce(new.caption, ''), 140), created_at = now()
        where id = (select id from public.notifications where user_id = f and kind = 'friend_post' and read_at is null
                    order by created_at desc limit 1)
          and not (new.user_id = any(coalesce(actors, array[actor])));
    else
      insert into public.notifications (user_id, actor, kind, post_id, text)
        values (f, new.user_id, 'friend_post', new.id, left(coalesce(new.caption, ''), 140));
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists on_friend_post_notify on public.posts;
create trigger on_friend_post_notify after insert on public.posts for each row execute function public.notify_friend_post();

select 'Part 2 of 3 done. Now run part 3.' as result;
