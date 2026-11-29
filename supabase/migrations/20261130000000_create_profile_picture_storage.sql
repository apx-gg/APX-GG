-- APX profile pictures
-- Review and explicitly approve this migration before applying it remotely.
-- Images are public-read so profile avatars can load without signed URLs.
-- Every write remains scoped to the authenticated user's UUID folder.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'apx-profile-pictures',
  'apx-profile-pictures',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "APX profile picture read own" on storage.objects;
create policy "APX profile picture read own"
on storage.objects for select
to authenticated
using (
  bucket_id = 'apx-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "APX profile picture upload own" on storage.objects;
create policy "APX profile picture upload own"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'apx-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and storage.extension(name) in ('jpg', 'jpeg', 'png', 'webp')
);

drop policy if exists "APX profile picture replace own" on storage.objects;
create policy "APX profile picture replace own"
on storage.objects for update
to authenticated
using (
  bucket_id = 'apx-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'apx-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and storage.extension(name) in ('jpg', 'jpeg', 'png', 'webp')
);

drop policy if exists "APX profile picture delete own" on storage.objects;
create policy "APX profile picture delete own"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'apx-profile-pictures'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
