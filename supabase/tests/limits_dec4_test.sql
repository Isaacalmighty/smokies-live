-- Update 61 (upload and spam limits). After the full setup and ../61_limits_dec4.sql:
--   psql -d t -f limits_dec4_test.sql      Every line should start with "ok".
\set ON_ERROR_STOP off
alter table storage.objects add column if not exists metadata jsonb;
alter table storage.objects add column if not exists created_at timestamptz default now();
alter table storage.objects add column if not exists owner_id text;
insert into auth.users (id, email, created_at) values ('61610001-0000-0000-0000-000000000001', 'oldie6161@x', now() - interval '30 days'), ('61610002-0000-0000-0000-000000000002', 'newbie6161@x', now()) on conflict do nothing;
grant insert, select on storage.objects to authenticated;
set role authenticated; set request.jwt.claim.sub = '61610001-0000-0000-0000-000000000001';
do $$ declare i int; n int := 0; begin
  for i in 1..160 loop begin
    insert into storage.objects (bucket_id, name, owner_id, metadata) values ('photos', '61610001-0000-0000-0000-000000000001/p' || i || '.jpg', '61610001-0000-0000-0000-000000000001', '{"size":300000}'); n := n + 1;
  exception when others then null; end; end loop;
  raise notice '% a normal account can add 150 photos a day, then stops (added %)', case when n = 150 then 'ok  ' else 'FAIL' end, n; end $$;
set request.jwt.claim.sub = '61610002-0000-0000-0000-000000000002';
do $$ declare i int; n int := 0; begin
  for i in 1..10 loop begin
    insert into storage.objects (bucket_id, name, owner_id, metadata) values ('photos', '61610002-0000-0000-0000-000000000002/v' || i || '.mp4', '61610002-0000-0000-0000-000000000002', '{"size":24000000}'); n := n + 1;
  exception when others then null; end; end loop;
  raise notice '% a brand-new account stops near 100 MB of video (added % of 24 MB)', case when n = 5 then 'ok  ' else 'FAIL' end, n; end $$;
do $$ declare i int; n int := 0; begin
  for i in 1..25 loop begin insert into public.groups (name, created_by) values ('g' || i, '61610002-0000-0000-0000-000000000002'); n := n + 1; exception when others then null; end; end loop;
  raise notice '% groups added directly stop at 20 (added %)', case when n = 20 then 'ok  ' else 'FAIL' end, n; end $$;
do $$ declare i int; n int := 0; begin
  for i in 1..50 loop begin insert into public.checkins (place_name, lng, lat) values ('Spot ' || i, -83.5, 35.7); n := n + 1; exception when others then null; end; end loop;
  raise notice '% check-ins stop at 40 a day (added %)', case when n = 40 then 'ok  ' else 'FAIL' end, n; end $$;
reset role; set request.jwt.claim.sub = '';
select case when public.upload_room() then 'ok   ' else 'FAIL ' end || 'server jobs (no signed-in person) are not limited';
