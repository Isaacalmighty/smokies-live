-- Business pages and deals (update 12). Run after supabase_stub.sql, ../setup.sql, ../12_businesses.sql
\set ON_ERROR_STOP on
insert into auth.users values ('aaaaaaaa-0000-0000-0000-00000000000a', 'admin@x'), ('bbbbbbbb-0000-0000-0000-00000000000b', 'owner@x'), ('cccccccc-0000-0000-0000-00000000000c', 'stranger@x');
insert into public.moderators (user_id) values ('aaaaaaaa-0000-0000-0000-00000000000a');

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid, false); execute 'set role ' || case when uid = '' then 'anon' else 'authenticated' end; end $$;
create or replace function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if not cond then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- the owner makes a page; it starts pending even if they try to make it live or featured
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
insert into public.businesses (name, kind, about, phone, website, town, lng, lat, hours) values ('  Joe''s Diner ', 'food', 'Biscuits', '(865) 555-0100', 'https://joes.example', 'Sevierville', -83.56, 35.87, array['', '0700-1400', '0700-1400', '0700-1400', '0700-1400', '0700-2100', '0800-2100']);
select pg_temp.ok((select status = 'pending' and name = 'Joe''s Diner' from public.businesses), 'new page starts pending, name trimmed');
do $$ begin update public.businesses set status = 'live'; raise exception 'FAILED: owner set status'; exception when insufficient_privilege then raise notice 'ok: owner cannot approve own page'; end $$;
do $$ begin update public.businesses set featured_until = now() + interval '9 days'; raise exception 'FAILED: owner featured'; exception when insufficient_privilege then raise notice 'ok: owner cannot feature own page'; end $$;
do $$ begin perform public.review_business((select id from public.businesses limit 1), 'live'); raise exception 'FAILED: owner reviewed'; exception when raise_exception then raise notice 'ok: owner cannot call review'; end $$;
do $$ begin insert into public.businesses (name, hours) values ('Bad hours', array['9-5','','','','','','']); raise exception 'FAILED: bad hours'; exception when check_violation then raise notice 'ok: bad hours refused'; end $$;
do $$ begin insert into public.businesses (name, website) values ('Bad site', 'javascript:alert(1)'); raise exception 'FAILED: bad url'; exception when check_violation then raise notice 'ok: non-https website refused'; end $$;
-- the owner can post a deal on their pending page (only they see it)
insert into public.deals (business_id, kind, title, ends_at) select id, 'special', 'Half-price pie', now() + interval '1 day' from public.businesses;
select pg_temp.ok((select count(*) = 1 from public.deals), 'owner sees own deal');

-- strangers and anon see nothing while pending
select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) = 0 from public.businesses), 'stranger cannot see pending page');
select pg_temp.ok((select count(*) = 0 from public.deals), 'stranger cannot see deals on pending page');
reset role; select pg_temp.as_user('');
select pg_temp.ok((select count(*) = 0 from public.businesses), 'anon cannot see pending page');

-- admin sees and approves it
reset role; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*) = 1 from public.businesses), 'admin sees pending page');
select public.review_business((select id from public.businesses limit 1), 'live');
select public.feature_business((select id from public.businesses limit 1), 30);

reset role; select pg_temp.as_user('');
select pg_temp.ok((select count(*) = 1 from public.businesses where featured_until > now() + interval '29 days'), 'anon sees live, featured page');
select pg_temp.ok((select count(*) = 1 from public.deals), 'anon sees deal on live page');
do $$ begin insert into public.business_follows (business_id) select id from public.businesses; raise exception 'FAILED: anon follow'; exception when insufficient_privilege then raise notice 'ok: anon cannot follow'; end $$;

-- a stranger can follow but not edit, delete, or post deals
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
insert into public.business_follows (business_id) select id from public.businesses;
select pg_temp.ok((select n = 1 from public.follower_counts()), 'follow counted');
update public.businesses set name = 'Hacked';
select pg_temp.ok((select name = 'Joe''s Diner' from public.businesses), 'stranger cannot rename');
delete from public.businesses;
select pg_temp.ok((select count(*) = 1 from public.businesses), 'stranger cannot delete');
do $$ begin insert into public.deals (business_id, title, ends_at) select id, 'Fake deal', now() + interval '1 day' from public.businesses; raise exception 'FAILED: stranger deal'; exception when insufficient_privilege then raise notice 'ok: stranger cannot post a deal'; end $$;
do $$ begin insert into public.businesses (name) values ('One'), ('Two'), ('Three'), ('Four'); raise exception 'FAILED: 4 pages'; exception when raise_exception then raise notice 'ok: 4th page refused'; end $$;

-- deals end within 31 days
reset role; select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
do $$ begin insert into public.deals (business_id, title, ends_at) select id, 'Forever', now() + interval '90 days' from public.businesses; raise exception 'FAILED: long deal'; exception when check_violation then raise notice 'ok: 90-day deal refused'; end $$;
-- the owner edits the about text: stays live. Renames it: back to pending, hidden from others
update public.businesses set about = 'Biscuits and gravy';
select pg_temp.ok((select status = 'live' from public.businesses), 'editing details keeps page live');
update public.businesses set name = 'Joe''s Place';
select pg_temp.ok((select status = 'pending' and featured_until is not null from public.businesses), 'rename sends page back for approval');
reset role; select pg_temp.as_user('cccccccc-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) = 0 from public.businesses), 'renamed page hidden until approved');
select pg_temp.ok((select count(*) = 0 from public.deals), 'its deals hidden too');

-- 20 running deals max
reset role; select pg_temp.as_user('aaaaaaaa-0000-0000-0000-00000000000a');
select public.review_business((select id from public.businesses limit 1), 'live');
reset role;
insert into public.deals (business_id, title, ends_at, created_at) select b.id, 'Deal ' || g, now() + interval '2 days', now() - interval '2 days' from public.businesses b, generate_series(1, 19) g;
select pg_temp.as_user('bbbbbbbb-0000-0000-0000-00000000000b');
do $$ begin insert into public.deals (business_id, title, ends_at) select id, 'One too many', now() + interval '1 day' from public.businesses; raise exception 'FAILED: 21st deal'; exception when raise_exception then raise notice 'ok: 21st running deal refused'; end $$;
-- owner deletes the page: deals and follows go with it
delete from public.businesses;
reset role;
select pg_temp.ok((select count(*) = 0 from public.deals) and (select count(*) = 0 from public.business_follows), 'deleting a page removes its deals and follows');
\echo ALL BUSINESS TESTS PASSED
