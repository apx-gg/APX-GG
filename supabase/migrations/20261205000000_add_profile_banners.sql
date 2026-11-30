begin;

-- Profile banners are public profile media. The path is stored on the profile;
-- files remain writable only by the account whose UUID owns the folder.
alter table public.profiles
  add column if not exists banner_url text;

grant select (banner_url) on public.profiles to anon, authenticated;
grant update (banner_url) on public.profiles to authenticated;

-- Do not silently change a pre-existing bucket's settings or contents. If a
-- bucket with this dedicated name already exists with different settings, stop
-- and require a manual review.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'apx-profile-banners',
  'apx-profile-banners',
  true,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

do $bucket_check$
declare
  banner_bucket storage.buckets%rowtype;
begin
  select * into banner_bucket
  from storage.buckets
  where id = 'apx-profile-banners';

  if not found
    or banner_bucket.name <> 'apx-profile-banners'
    or banner_bucket.public is not true
    or banner_bucket.file_size_limit <> 8388608
    or banner_bucket.allowed_mime_types is distinct from array['image/jpeg', 'image/png', 'image/webp'] then
    raise exception 'The apx-profile-banners bucket already exists with different settings; review it before applying this migration.';
  end if;
end;
$bucket_check$;

create policy "APX profile banners owner can read"
on storage.objects for select
to authenticated
using (
  bucket_id = 'apx-profile-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "APX profile banners upload own"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'apx-profile-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
);

create policy "APX profile banners replace own"
on storage.objects for update
to authenticated
using (
  bucket_id = 'apx-profile-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'apx-profile-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
);

create policy "APX profile banners delete own"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'apx-profile-banners'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

commit;
