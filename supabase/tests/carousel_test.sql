-- Update 62 (carousel posts + 4 posts an hour). After the full setup, ../61_limits_dec4.sql and ../62_posts_carousel.sql:
--   psql -d t -f carousel_test.sql      Every line should start with "ok".
\set ON_ERROR_STOP off
insert into auth.users (id, email) values ('62620001-0000-0000-0000-000000000001', 'carol62@x'), ('62620002-0000-0000-0000-000000000002', 'dave62@x') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = '62620001-0000-0000-0000-000000000001';
do $$ declare me text := 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/62620001-0000-0000-0000-000000000001/';
  them text := 'https://uamuqhkpbszogmdusfqr.supabase.co/storage/v1/object/public/photos/62620002-0000-0000-0000-000000000002/';
begin
  begin insert into public.posts (caption, image_url, more_images) values ('trip', me || 'a.jpg', array[me || 'b.jpg', me || 'c.jpg']);
    raise notice 'ok   a post with 3 of your own photos works';
  exception when others then raise notice 'FAIL carousel refused: %', sqlerrm; end;
  begin insert into public.posts (caption, image_url, more_images) values ('x', me || 'd.jpg', array[them || 'z.jpg']);
    raise notice 'FAIL someone else''s photo accepted';
  exception when others then raise notice 'ok   someone else''s photo can''t be slipped into a carousel'; end;
  begin insert into public.posts (caption, more_images) values ('x', array[me || 'e.jpg']);
    raise notice 'FAIL extra photos without a first photo accepted';
  exception when others then raise notice 'ok   extra photos need a first photo'; end;
  begin insert into public.posts (caption, image_url, more_images) values ('x', me || 'f.jpg', array_fill(me || 'g.jpg', array[10]));
    raise notice 'FAIL 11 photos accepted';
  exception when others then raise notice 'ok   at most 10 photos in one post'; end;
end $$;
do $$ declare i int; n int := 0; msg text; begin
  for i in 1..5 loop begin insert into public.posts (caption) values ('hello ' || i); n := n + 1; exception when others then msg := sqlerrm; end; end loop;
  raise notice '% 4 posts an hour: the carousel + 3 more went in, the 5th stopped (added %)', case when n = 3 then 'ok  ' else 'FAIL' end, n;
  raise notice '% the message is friendly: %', case when msg like 'You''ve shared 4 posts%min%' then 'ok  ' else 'FAIL' end, msg; end $$;
do $$ begin insert into public.posts (caption, tag) values ('my day', 'story:2'); raise notice 'ok   stories don''t count'; exception when others then raise notice 'FAIL story blocked: %', sqlerrm; end $$;
set request.jwt.claim.sub = '62620002-0000-0000-0000-000000000002';
do $$ begin insert into public.posts (caption) values ('hi'); raise notice 'ok   another person can still post'; exception when others then raise notice 'FAIL %', sqlerrm; end $$;
reset role; set request.jwt.claim.sub = '';
select case when count(*) = 1 then 'ok   ' else 'FAIL ' end || 'the feed view shows the extra photos' from public.post_feed where cardinality(more_images) = 2 and user_id = '62620001-0000-0000-0000-000000000001';
insert into public.media_checks (bucket, name, owner, verdict) values ('photos', '62620001-0000-0000-0000-000000000001/c.jpg', '62620001-0000-0000-0000-000000000001', 'blocked') on conflict (bucket, name) do update set verdict = 'blocked';
select case when hidden then 'ok   ' else 'FAIL ' end || 'a blocked extra photo takes the post down' from public.posts where caption = 'trip' and user_id = '62620001-0000-0000-0000-000000000001';
select case when public.owner_drop_posts((select array_agg(id) from public.posts where caption = 'trip')) = 1 then 'ok   ' else 'FAIL ' end || 'clean-up still removes carousel posts';
