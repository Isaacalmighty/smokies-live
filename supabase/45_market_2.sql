-- Smokies Live update 45, part 2 of 2: Marketplace helpers and tidy-up.
-- Run part 1 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
-- If Supabase shows "Potential issues detected", press "Run without RLS".

-- What a buyer sees about a seller before messaging: how long they've been here and how many
-- things they've sold. Nothing private, and nothing at all about someone who blocked you.
create or replace function public.seller_info(who uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.can_see_user(who) then null else jsonb_build_object(
    'joined', (select created_at from public.profiles where id = who),
    'sold', (select count(*) from public.listings l join public.posts p on p.id = l.post_id
             where l.user_id = who and l.status = 'sold' and not p.hidden),
    'active', (select count(*) from public.listings l join public.posts p on p.id = l.post_id
               where l.user_id = who and l.status <> 'sold' and l.expires_at > now() and not p.hidden),
    'removed', (select count(*) > 0 from public.posts p where p.user_id = who and p.hidden and coalesce(p.tag, '') ~ '^S:'
                and p.created_at > now() - interval '90 days')
  ) end;
$$;
revoke all on function public.seller_info(uuid) from public;
grant execute on function public.seller_info(uuid) to anon, authenticated;

-- Sold and ended listings leave 30 days later (their post, likes and comments go with them).
-- A listing that never got its details (the phone lost signal halfway) goes after 2 days.
do $$ begin perform cron.unschedule('smokies-market'); exception when others then null; end $$;
select cron.schedule('smokies-market', '23 4 * * *', $job$
  delete from public.posts p using public.listings l
  where l.post_id = p.id and (l.expires_at < now() - interval '30 days' or (l.status = 'sold' and l.sold_at < now() - interval '30 days'));
  delete from public.posts p where coalesce(p.tag, '') ~ '^S:' and p.created_at < now() - interval '2 days'
    and not exists (select 1 from public.listings l where l.post_id = p.id);
$job$);

-- new listings show up live for people browsing
do $$ begin alter publication supabase_realtime add table public.listings; exception when duplicate_object then null; end $$;

select 'All done. The Marketplace is on.' as result;
