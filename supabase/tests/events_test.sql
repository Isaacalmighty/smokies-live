-- events "I'm going" (update 11). Run after supabase_stub.sql + setup.sql (+ ALL_UPDATES.sql, + 10_friends.sql to check friends)
\set ON_ERROR_STOP off
insert into auth.users values ('a1111111-1111-1111-1111-111111111111','isaac@x'),('a2222222-2222-2222-2222-222222222222','mom@x'),('a3333333-3333-3333-3333-333333333333','stranger@x'),('a4444444-4444-4444-4444-444444444444','pal@x') on conflict do nothing;
update public.profiles set name = 'Mom' where id = 'a2222222-2222-2222-2222-222222222222';
-- Isaac and Mom share a family group
set role authenticated; set request.jwt.claim.sub = 'a1111111-1111-1111-1111-111111111111';
select id as gid from public.create_group('Events Fam') \gset
reset role; insert into public.group_members (group_id, user_id) values (:'gid', 'a2222222-2222-2222-2222-222222222222');
-- everyone says they're going to the parade
set role authenticated;
set request.jwt.claim.sub = 'a2222222-2222-2222-2222-222222222222'; insert into public.event_going (event_id, title, starts) values ('parade', 'Parade', current_date + 4);
set request.jwt.claim.sub = 'a3333333-3333-3333-3333-333333333333'; insert into public.event_going (event_id, title, starts) values ('parade', 'Parade', current_date + 4);
\echo stranger cannot sign Mom up (expect error):
insert into public.event_going (event_id, user_id) values ('concert', 'a2222222-2222-2222-2222-222222222222');
set request.jwt.claim.sub = 'a4444444-4444-4444-4444-444444444444'; insert into public.event_going (event_id, title) values ('parade', 'Parade');
\echo pal sees only own rows (expect 1):
select count(*) from public.event_going;
set request.jwt.claim.sub = 'a1111111-1111-1111-1111-111111111111';
\echo Isaac: 3 going, me false, people = [Mom] (pal shows only when friends):
select event_id, going, me, people->>0 is not null as has_people, jsonb_array_length(people) n, people->0->>'name' first from public.event_people(array['parade','nothing']);
insert into public.event_going (event_id, title) values ('parade', 'Parade');
select going, me from public.event_people(array['parade']);
\echo stranger deletes Mom row (expect 0 rows gone):
set request.jwt.claim.sub = 'a3333333-3333-3333-3333-333333333333'; delete from public.event_going where user_id = 'a2222222-2222-2222-2222-222222222222';
\echo stranger sees count but no names (expect 4, 0):
select going, jsonb_array_length(people) from public.event_people(array['parade']);
set role anon; set request.jwt.claim.sub = '';
\echo anon sees count (4) and nobody:
select going, me, jsonb_array_length(people) from public.event_people(array['parade']);
\echo anon cannot insert (error):
insert into public.event_going (event_id) values ('parade');
\echo knows_person not callable directly (error):
select public.knows_person('a1111111-1111-1111-1111-111111111111','a2222222-2222-2222-2222-222222222222');
reset role;
