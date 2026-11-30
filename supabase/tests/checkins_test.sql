\set ON_ERROR_STOP off
-- check-ins: only you can see, change or delete yours; no future visits; photos only in your own folder
insert into auth.users values ('11111111-1111-1111-1111-111111111111','isaac@x'),('22222222-2222-2222-2222-222222222222','mom@x') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.checkins (place_name, kind, lng, lat, note) values ('Laurel Falls', 'water', -83.593, 35.677, 'Pretty!');
insert into public.checkins (place_name, kind, lng, lat, visited_on, photo_path) values ('Mount Le Conte', 'peak', -83.437, 35.654, date '2019-07-04', '11111111-1111-1111-1111-111111111111/abc-1.jpg');
select 'isaac sees own (expect 2)', count(*) from public.checkins;
\echo isaac files a visit next month (expect error):
insert into public.checkins (place_name, lng, lat, visited_on) values ('Future', -83.5, 35.7, current_date + 40);
\echo isaac points at the photo of mom (expect error):
insert into public.checkins (place_name, lng, lat, photo_path) values ('X', -83.5, 35.7, '22222222-2222-2222-2222-222222222222/a.jpg');
\echo isaac files one under mom (expect error):
insert into public.checkins (user_id, place_name, lng, lat) values ('22222222-2222-2222-2222-222222222222', 'X', -83.5, 35.7);
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'mom sees isaac (expect 0)', count(*) from public.checkins;
\echo mom tries to change or delete isaac (expect UPDATE 0 / DELETE 0):
update public.checkins set note = 'hacked';
delete from public.checkins;
reset role;
select 'isaac still has 2, unchanged notes (expect 2, 0)', count(*), count(*) filter (where note = 'hacked') from public.checkins;
set role anon;
\echo anon reads (expect error):
select count(*) from public.checkins;
reset role;
