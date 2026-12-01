-- Smokies Live update 47, part 3 of 3: starter public groups.
-- Run parts 1 and 2 first. Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
--
-- Makes 8 public groups so the Groups page isn't empty on day one. They belong to the first
-- moderator (you), so you can edit or delete any of them later. If no moderator is set up yet,
-- nothing is made: add yourself as a moderator, then run this part again.

do $$
declare owner uuid := (select user_id from public.moderators order by created_at limit 1);
  r record;
begin
  if owner is null then raise notice 'No moderator yet, so no starter groups were made.'; return; end if;
  for r in select * from (values
    ('Hiking the Smokies', '🥾', '#3f8f4f', 'outdoors', 'Trail reports, trip photos, hiking buddies and questions. Leave no trace, and always check the weather.'),
    ('Fishing the creeks and lakes', '🎣', '#3a7ca5', 'fishing', 'Little River, Douglas Lake, the Pigeon and every creek in between. Catches, tips and what''s biting.'),
    ('Yard sales and swaps', '🏷️', '#d9772b', 'swap', 'Yard sales, estate sales and trades around Sevier and Jefferson counties. For single items, use the Marketplace.'),
    ('Smokies photography', '📷', '#8a5ad9', 'photos', 'Sunrises, wildlife (from a safe distance), fog in the valleys and fall color. Share your best shots.'),
    ('Neighbors helping neighbors', '🤝', '#c94f5a', 'help', 'Need a hand, a ride, a tool or a recommendation? Ask here. Storm clean-up and help after floods too.'),
    ('Local eats', '🍳', '#e0a33a', 'food', 'Where locals eat. Biscuits, barbecue, new places and old favorites.'),
    ('Church and community', '⛪', '#5a8fd9', 'faith', 'Church suppers, revivals, school fundraisers, benefit singings and community news.'),
    ('Sevier County history', '🕰️', '#8b6b4a', 'history', 'Old photos, family stories, Elkmont, Cades Cove and how things used to be.')
  ) as t(name, emoji, color, topic, about) loop
    if not exists (select 1 from public.groups where visibility = 'public' and lower(name) = lower(r.name)) then
      insert into public.groups (name, emoji, color, created_by, visibility, status, topic, about)
      values (r.name, r.emoji, r.color, owner, 'public', 'live', r.topic, r.about);
    end if;
  end loop;
end $$;

select case when exists (select 1 from public.moderators) then 'All done. Public groups are on, with 8 starter groups.'
  else 'Public groups are on. No starter groups yet: add yourself as a moderator, then run this part again.' end as result;
