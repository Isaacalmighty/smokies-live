-- Smokies Live update 63: "Delete my account" (Google Play requires it inside the app).
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.
--
-- Deletes the signed-in person's login. Everything of theirs is linked to it with
-- "on delete cascade", so their profile, posts, comments, likes, messages, group memberships,
-- check-ins, business pages, ads and devices go with it. The app removes their public photo
-- folder first; any file left behind is tried here too.

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  begin
    delete from storage.objects where owner = me;   -- newer Supabase projects may refuse this; the app already removed the photos
  exception when others then null;
  end;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

select 'Update 63 done: Delete my account is on.' as result;
