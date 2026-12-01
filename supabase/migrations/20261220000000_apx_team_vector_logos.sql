begin;

-- The profile badge direction was replaced by a team logo next to the team name.
-- Keep the unused profile badge column/function for compatibility and to avoid
-- deleting any data that may already have been written.

alter table public.apx_teams add column if not exists logo_path text;
update storage.buckets
set allowed_mime_types=array_append(allowed_mime_types,'image/svg+xml')
where id='apx-team-assets' and not ('image/svg+xml'=any(allowed_mime_types));

drop policy if exists "Team staff manage private team assets" on storage.objects;
create policy "Team staff manage private team assets" on storage.objects
  for all to authenticated
  using (
    bucket_id='apx-team-assets'
    and public.apx_team_is_staff(((storage.foldername(name))[1])::uuid)
    and coalesce((storage.foldername(name))[2], '') not in ('avatar','logo')
  )
  with check (
    bucket_id='apx-team-assets'
    and public.apx_team_can_manage(((storage.foldername(name))[1])::uuid)
    and coalesce((storage.foldername(name))[2], '') not in ('avatar','logo')
    and owner_id=(select auth.uid())::text
  );

create policy "Team owners manage vector logos" on storage.objects
  for all to authenticated
  using (bucket_id='apx-team-assets' and (storage.foldername(name))[2]='logo' and public.apx_team_role(((storage.foldername(name))[1])::uuid)='owner')
  with check (bucket_id='apx-team-assets' and (storage.foldername(name))[2]='logo' and public.apx_team_role(((storage.foldername(name))[1])::uuid)='owner' and owner_id=(select auth.uid())::text);

commit;
