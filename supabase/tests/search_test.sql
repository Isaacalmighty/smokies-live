-- One search for everything (update 44).
-- Run after the update 30 setup in README.md (10, 20, 22 and 30 in), then:
--   psql -d t -f ../44_search.sql -f search_test.sql
-- people: isaac, mom (isaac's friend + family group), troll (blocked by isaac), neighbor,
-- stranger (not friends with anyone), banned
\set ON_ERROR_STOP off
insert into auth.users values ('11111111-1111-1111-1111-111111111111','isaac@x'),('22222222-2222-2222-2222-222222222222','mom@x'),('33333333-3333-3333-3333-333333333333','troll@x'),
  ('44444444-4444-4444-4444-444444444444','neighbor@x'),('55555555-5555-5555-5555-555555555555','stranger@x'),('66666666-6666-6666-6666-666666666666','banned@x') on conflict do nothing;
update public.profiles set handle = split_part(u.email, '@', 1) from auth.users u where u.id = profiles.id;
update public.profiles set name = 'Linda Harker' where handle = 'mom';
update public.profiles set name = 'Isaac Harker' where handle = 'isaac';
update public.profiles set name = 'Harker Troll' where handle = 'troll';
update public.profiles set name = 'Harker Banned' where handle = 'banned';
\set isaac '11111111-1111-1111-1111-111111111111'
\set mom '22222222-2222-2222-2222-222222222222'
\set troll '33333333-3333-3333-3333-333333333333'
\set nb '44444444-4444-4444-4444-444444444444'
\set st '55555555-5555-5555-5555-555555555555'
\set ban '66666666-6666-6666-6666-666666666666'

set role authenticated;
set request.jwt.claim.sub = :'isaac';
select public.add_friend(:'mom');
insert into public.blocks (blocked) values (:'troll');
select (public.create_group('Family')).id as gid \gset
select public.new_invite_code(:'gid') as code \gset
set request.jwt.claim.sub = :'mom';
select public.add_friend(:'isaac');
select (public.join_group(:'code')).name;
insert into public.posts (caption, friends_only) values ('Laurel Falls friends only #waterfall', true);
insert into public.posts (caption, group_id) values ('Laurel Falls family only #waterfall', :'gid');
insert into public.posts (caption) values ('Laurel Falls public #waterfall');
insert into public.posts (caption, tag) values ('Laurel Falls story', 'story');
set request.jwt.claim.sub = :'troll';
insert into public.posts (caption) values ('Laurel Falls troll #waterfall');
set request.jwt.claim.sub = :'nb';
insert into public.posts (caption, place_name) values ('Pretty morning', 'Laurel Falls Trail');
insert into public.posts (caption) values ('Laurel Falls taken down #waterfall');
insert into public.posts (caption) values ('Secret tag #privatething');
set request.jwt.claim.sub = :'st';
insert into public.posts (caption, friends_only) values ('Stranger friends only #privatething', true);
set request.jwt.claim.sub = :'ban';
insert into public.posts (caption) values ('Laurel Falls banned #waterfall');
reset role;
update public.posts set hidden = true where caption = 'Laurel Falls taken down #waterfall';
insert into public.bans (user_id) values (:'ban');
delete from public.posts where caption = 'Secret tag #privatething';

create function pg_temp.captions(j jsonb) returns text language sql as $$
  select coalesce(string_agg(x->>'caption', ' | ' order by x->>'caption'), '(none)') from jsonb_array_elements(j->'posts') x $$;
create function pg_temp.handles(j jsonb) returns text language sql as $$
  select coalesce(string_agg(x->>'handle', ',' order by x->>'handle'), '(none)') from jsonb_array_elements(j->'people') x $$;
create function pg_temp.tags(j jsonb) returns text language sql as $$
  select coalesce(string_agg((x->>'tag') || ':' || (x->>'posts'), ',' order by x->>'tag'), '(none)') from jsonb_array_elements(j->'tags') x $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

set role authenticated;
-- isaac: friend + family member of mom, blocked the troll
set request.jwt.claim.sub = :'isaac';
select 'isaac laurel falls (want family, friends only, public, Pretty morning)', pg_temp.captions(public.search_everything('laurel falls', 20));
select 'isaac people harker (want isaac,mom)', pg_temp.handles(public.search_everything('harker'));
select 'isaac people "linda harker" (want mom)', pg_temp.handles(public.search_everything('linda harker'));
select 'isaac people "isaacharker" joined (want isaac)', pg_temp.handles(public.search_everything('isaacharker'));
select 'isaac hashtag water (want waterfall:3)', pg_temp.tags(public.search_everything('#water'));
select 'isaac hashtag privatething (want none)', pg_temp.tags(public.search_everything('privatething'));
select 'isaac group name shown (want Family)', (select string_agg(x->>'group_name', ',') from jsonb_array_elements(public.search_everything('family only')->'posts') x);
select 'isaac only people (want posts 0)', jsonb_array_length(public.search_everything('harker', 6, 'people')->'posts');

-- stranger: sees only public posts, no blocked/banned/hidden
set request.jwt.claim.sub = :'st';
select 'stranger laurel falls (want public, troll, Pretty morning)', pg_temp.captions(public.search_everything('laurel falls', 20));
select 'stranger hashtag (want waterfall:2)', pg_temp.tags(public.search_everything('waterfall'));
select 'stranger own friends-only tag (want privatething:1)', pg_temp.tags(public.search_everything('privatething'));
select 'stranger people harker (want isaac,mom,troll)', pg_temp.handles(public.search_everything('harker'));

-- troll: isaac blocked them, so isaac disappears for the troll too
set request.jwt.claim.sub = :'troll';
select 'troll people harker (want mom,troll)', pg_temp.handles(public.search_everything('harker'));

-- signed out
reset role; set role anon; set request.jwt.claim.sub = '';
select 'anon laurel falls (want public, troll, Pretty morning)', pg_temp.captions(public.search_everything('laurel falls', 20));

-- tricky input
set role authenticated; set request.jwt.claim.sub = :'isaac';
select 'wildcards only (want 0 posts)', jsonb_array_length(public.search_everything('%%__', 40)->'posts');
select 'one letter (want 0 people)', jsonb_array_length(public.search_everything('h')->'people');
select 'blank (want {})', public.search_everything(null)::text;
select 'quotes and symbols ok (want isaac,mom)', pg_temp.handles(public.search_everything('"harker";--%'));
select 'lim capped at 40', jsonb_array_length(public.search_everything('laurel', 5000)->'posts') <= 40;
select 'hidden tag list not readable (want ERROR)', count(*) from public.hidden_hashtags;
reset role;
insert into public.hidden_hashtags (tag) values ('waterfall');
set role authenticated; set request.jwt.claim.sub = :'isaac';
select 'moderator-hidden hashtag (want none)', pg_temp.tags(public.search_everything('waterfall'));
select 'posts still found by words (want 3)', jsonb_array_length(public.search_everything('laurel falls waterfall', 20)->'posts');
reset role;
