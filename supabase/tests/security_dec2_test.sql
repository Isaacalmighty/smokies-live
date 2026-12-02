-- Update 60 (notification sign-up limits). After the full setup and ../60_security_dec2.sql:
--   psql -d t -f security_dec2_test.sql      Every line should start with "ok".
\set ON_ERROR_STOP off
insert into auth.users (id, email) values ('77777777-7777-7777-7777-777777777777', 'z@x') on conflict do nothing;
insert into public.profiles (id, handle) values ('77777777-7777-7777-7777-777777777777', 'zed') on conflict do nothing;
set role anon; set request.jwt.claim.sub = '';
do $$ begin perform public.register_web_push('{"endpoint":"https://evil.example/x","keys":{"p256dh":"a","auth":"b"}}'); raise notice 'FAIL a stranger site was accepted'; exception when others then raise notice 'ok   a website sign-up to a stranger site is refused'; end $$;
do $$ begin perform public.register_web_push('{"endpoint":"https://fcm.googleapis.com/fcm/send/abc","keys":{"p256dh":"a","auth":"b"}}'); raise notice 'ok   a real Chrome sign-up works'; exception when others then raise notice 'FAIL real Chrome sign-up refused: %', sqlerrm; end $$;
do $$ begin perform public.register_device('bad token with spaces and stuff', 'android'); raise notice 'FAIL odd token accepted'; exception when others then raise notice 'ok   an odd phone token is refused'; end $$;
do $$ declare i int; n int := 0; begin
  for i in 1..320 loop begin perform public.register_device('flood' || lpad(i::text, 20, '0'), 'android'); n := n + 1; exception when others then null; end; end loop;
  raise notice '% signed-out flood stopped at % (want 299)', case when n = 299 then 'ok  ' else 'FAIL' end, n; end $$;
do $$ begin perform public.register_web_push('{"endpoint":"https://fcm.googleapis.com/fcm/send/abc","keys":{"p256dh":"a","auth":"c"}}'); raise notice 'ok   an existing sign-up can still refresh during a flood'; exception when others then raise notice 'FAIL refresh blocked: %', sqlerrm; end $$;
set role authenticated; set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$ declare i int; begin for i in 1..18 loop perform public.register_device('mine' || lpad(i::text, 20, '0'), 'ios'); end loop; exception when others then raise notice 'FAIL account sign-ups: %', sqlerrm; end $$;
reset role;
select case when count(*) = 15 then 'ok   ' else 'FAIL ' end || 'one account keeps its newest 15 devices (has ' || count(*) || ')' from public.devices where user_id = '77777777-7777-7777-7777-777777777777';
set role authenticated;
do $$ begin perform public.device_trim(); raise notice 'FAIL helper callable'; exception when others then raise notice 'ok   the helpers can''t be called directly'; end $$;
do $$ begin insert into public.event_going (event_id, title, link) values ('e1', 't', 'javascript:alert(1)'); raise notice 'FAIL code link saved'; exception when others then raise notice 'ok   an "I''m going" link that runs code is refused'; end $$;
do $$ begin insert into public.event_going (event_id, title, link) values ('e2', 't', 'https://gatlinburg.com/events'); raise notice 'ok   a normal event link is kept'; exception when others then raise notice 'FAIL normal link: %', sqlerrm; end $$;
reset role;
