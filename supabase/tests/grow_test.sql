\set ON_ERROR_STOP off
-- invites, badges, business QR scans (update 45)
-- isaac (old account), newbie (made today), old (30 days old), blocked (made today, blocked isaac), spam (made today)
insert into auth.users (id, email, created_at) values
  ('11111111-1111-1111-1111-111111111111','isaac@x', now() - interval '90 days'),
  ('22222222-2222-2222-2222-222222222222','newbie@x', now()),
  ('33333333-3333-3333-3333-333333333333','old@x', now() - interval '30 days'),
  ('44444444-4444-4444-4444-444444444444','blocked@x', now()) on conflict do nothing;
update public.profiles set name = 'Isaac Harker' where id = '11111111-1111-1111-1111-111111111111';

set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'code is 6 letters (want t)', public.my_invite_code() ~ '^[2-9A-HJKMNP-Z]{6}$';
select 'same code twice (want t)', public.my_invite_code() = public.my_invite_code();
select 'isaac claims own (want self)', public.claim_invite(public.my_invite_code());
create temp table k as select public.my_invite_code() c; grant select on k to anon, authenticated;

reset role; set role anon; set request.jwt.claim.sub = '';
select 'anon lookup shows first name only (want Isaac)', first_name from public.invite_lookup((select c from k));
select 'anon lookup lowercase works (want 1)', count(*) from public.invite_lookup(lower((select c from k)));
select 'anon wrong code (want 0)', count(*) from public.invite_lookup('ZZZZZZ');
select 'anon cannot read codes (want error or 0)', count(*) from public.invite_codes;
select 'anon cannot claim (want error)', public.claim_invite((select c from k));
select 'anon cannot make a code (want error)', public.my_invite_code();

reset role; set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'newbie cannot read isaac code (want 0)', count(*) from public.invite_codes;
select 'newbie bad code (want no_code)', public.claim_invite('ZZZZZZ');
select 'newbie claims (want joined)', public.claim_invite((select c from k));
select 'newbie claims again (want already)', public.claim_invite((select c from k));
select 'now friends (want t)', public.are_friends('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222');
insert into public.invites (invitee, inviter) values ('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111');
update public.invites set inviter = '22222222-2222-2222-2222-222222222222';
select 'direct writes refused (want 1)', count(*) from public.invites;

set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select 'old account (want too_old)', public.claim_invite((select c from k));

reset role; insert into public.blocks (blocker, blocked) values ('44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111');
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select 'blocked pair (want no_code)', public.claim_invite((select c from k));

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'isaac count (want 1)', public.invite_count('11111111-1111-1111-1111-111111111111');
select 'isaac told (want friend_accept invite)', kind, text from public.notifications where actor = '22222222-2222-2222-2222-222222222222';
reset role; set role anon;
select 'anyone sees the count (want 1)', public.invite_count('11111111-1111-1111-1111-111111111111');
select 'member number (want 1 or small)', public.member_number('11111111-1111-1111-1111-111111111111') between 1 and 10;

-- daily cap
reset role;
insert into auth.users (id, email, created_at) select gen_random_uuid(), 'f' || g || '@x', now() from generate_series(1, 31) g;
insert into public.invites (invitee, inviter) select p.id, '11111111-1111-1111-1111-111111111111' from public.profiles p join auth.users u on u.id = p.id where u.email like 'f%@x' and u.email <> 'f31@x' limit 29;
select set_config('request.jwt.claim.sub', (select u.id::text from auth.users u where email = 'f31@x'), false) is not null as ok; set role authenticated;
select 'past 30 a day (want busy)', public.claim_invite((select c from k));

-- business QR scans
reset role;
insert into public.businesses (id, owner, name, status) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','Isaac Cafe','live'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','11111111-1111-1111-1111-111111111111','Pending Shop','pending');
update public.businesses set status = 'live' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
set role anon; set request.jwt.claim.sub = '';
select public.biz_scan('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'); select public.biz_scan('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'); select public.biz_scan('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select 'anon cannot read scans (want error)', count(*) from public.biz_scans;
select 'anon cannot read stats (want error)', * from public.biz_scan_stats('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
reset role; set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'stranger stats (want 0 0 0 0)', * from public.biz_scan_stats('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select 'stranger rows (want 0)', count(*) from public.biz_scans;
insert into public.biz_scans values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', current_date - 1, 999);
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'owner stats (want 2 2 2 2)', * from public.biz_scan_stats('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select 'pending page not counted (want 0)', total from public.biz_scan_stats('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
