begin;

create table public.apx_clips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 96),
  description text not null default '' check (char_length(description) <= 1200),
  game_id text not null check (char_length(btrim(game_id)) between 1 and 64),
  category text not null default 'highlight'
    check (category in ('highlight','clutch','funny','educational','guide','mechanics','strategy','other')),
  visibility text not null default 'private' check (visibility in ('private','friends','public')),
  status text not null default 'uploading' check (status in ('uploading','ready','archived','failed')),
  storage_path text not null unique,
  original_name text not null check (char_length(original_name) between 1 and 180),
  upload_size bigint not null check (upload_size > 0),
  mime_type text not null check (mime_type in ('video/mp4','video/webm')),
  file_size bigint check (file_size is null or file_size > 0),
  duration_ms integer check (duration_ms is null or duration_ms > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint apx_clips_upload_path_owner check (storage_path like owner_id::text || '/' || id::text || '/original.%')
);

create index apx_clips_owner_recent on public.apx_clips(owner_id, created_at desc) where status <> 'archived';
create index apx_clips_discovery on public.apx_clips(created_at desc) where status = 'ready' and visibility = 'public';

alter table public.apx_clips enable row level security;
revoke all on public.apx_clips from public, anon, authenticated;
grant select on public.apx_clips to authenticated;
grant insert (id,owner_id,title,description,game_id,category,visibility,status,storage_path,original_name,upload_size,mime_type,duration_ms)
  on public.apx_clips to authenticated;
grant update (title,description,game_id,category,visibility,updated_at)
  on public.apx_clips to authenticated;
grant delete on public.apx_clips to authenticated;

create or replace function public.apx_clip_can_view(p_clip_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1 from public.apx_clips c
    where c.id = p_clip_id
      and (
        c.owner_id = (select auth.uid())
        or (c.status = 'ready' and (
          c.visibility = 'public'
          or c.visibility = 'friends' and exists (
            select 1 from public.friendships f
            where f.user_one_id = least(c.owner_id, (select auth.uid()))
              and f.user_two_id = greatest(c.owner_id, (select auth.uid()))
              and not exists (
                select 1 from public.user_blocks b
                where (b.blocker_id = c.owner_id and b.blocked_id = (select auth.uid()))
                   or (b.blocker_id = (select auth.uid()) and b.blocked_id = c.owner_id)
              )
          )
        ))
      )
  );
$function$;
revoke all on function public.apx_clip_can_view(uuid) from public, anon;
grant execute on function public.apx_clip_can_view(uuid) to authenticated;

create policy "Players can view permitted clips"
  on public.apx_clips for select to authenticated
  using (public.apx_clip_can_view(id));

create policy "Players can start private clip uploads"
  on public.apx_clips for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and status = 'uploading'
    and visibility = 'private'
  );

create policy "Players can edit their clip metadata"
  on public.apx_clips for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and status in ('uploading','ready','archived')
  );

create policy "Players can delete their own clips"
  on public.apx_clips for delete to authenticated
  using (owner_id = (select auth.uid()));

create table public.apx_clip_saves (
  user_id uuid not null references public.profiles(id) on delete cascade,
  clip_id uuid not null references public.apx_clips(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, clip_id)
);
create index apx_clip_saves_user_recent on public.apx_clip_saves(user_id, created_at desc);
alter table public.apx_clip_saves enable row level security;
revoke all on public.apx_clip_saves from public, anon, authenticated;
grant select, delete on public.apx_clip_saves to authenticated;
grant insert (user_id,clip_id) on public.apx_clip_saves to authenticated;
create policy "Players can view their saved clips"
  on public.apx_clip_saves for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Players can save visible clips"
  on public.apx_clip_saves for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.apx_clip_can_view(clip_id)
  );
create policy "Players can remove their saved clips"
  on public.apx_clip_saves for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.apx_finalize_clip_upload(p_clip_id uuid, p_detected_mime text)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  clip_row public.apx_clips%rowtype;
  object_metadata jsonb;
  actual_size bigint;
  stored_mime text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'Only the APX clip validator can finalize an upload';
  end if;
  select * into clip_row from public.apx_clips where id = p_clip_id for update;
  if not found or clip_row.status <> 'uploading' then
    raise exception using errcode = '42501', message = 'Clip upload is not awaiting validation';
  end if;
  select o.metadata into object_metadata from storage.objects o
    where o.bucket_id = 'apx-clips' and o.name = clip_row.storage_path;
  if not found then raise exception using errcode = 'P0002', message = 'Uploaded clip was not found'; end if;
  stored_mime := object_metadata->>'mimetype';
  actual_size := nullif(object_metadata->>'size','')::bigint;
  if p_detected_mime not in ('video/mp4','video/webm')
     or clip_row.mime_type is distinct from p_detected_mime
     or stored_mime is distinct from p_detected_mime
     or actual_size is null or actual_size <= 0
     or actual_size <> clip_row.upload_size then
    raise exception using errcode = '22023', message = 'Uploaded video validation failed';
  end if;
  update public.apx_clips set status='ready', mime_type=p_detected_mime, file_size=actual_size, updated_at=now()
    where id=p_clip_id;
end;
$function$;
revoke all on function public.apx_finalize_clip_upload(uuid,text) from public, anon, authenticated;
grant execute on function public.apx_finalize_clip_upload(uuid,text) to service_role;

create or replace function public.apx_fail_clip_upload(p_clip_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $function$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'Only the APX clip validator can fail an upload';
  end if;
  update public.apx_clips set status='failed', updated_at=now()
    where id=p_clip_id and status='uploading';
end;
$function$;
revoke all on function public.apx_fail_clip_upload(uuid) from public, anon, authenticated;
grant execute on function public.apx_fail_clip_upload(uuid) to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('apx-clips','apx-clips',false,null,array['video/mp4','video/webm'])
on conflict (id) do update set public=false, allowed_mime_types=excluded.allowed_mime_types;

create policy "Clip owners upload their own original videos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'apx-clips'
    and owner_id = (select auth.uid())::text
    and name ~* ('^' || (select auth.uid())::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/original[.](mp4|webm)$')
    and metadata->>'mimetype' in ('video/mp4','video/webm')
    and exists (
      select 1 from public.apx_clips c
      where c.id::text = split_part(name,'/',2)
        and c.owner_id = (select auth.uid())
        and c.storage_path = name
        and c.status = 'uploading'
        and c.mime_type = metadata->>'mimetype'
    )
  );

create policy "Clip owners continue their own original videos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'apx-clips'
    and owner_id = (select auth.uid())::text
    and exists (
      select 1 from public.apx_clips c
      where c.storage_path = name
        and c.owner_id = (select auth.uid())
        and c.status = 'uploading'
    )
  )
  with check (
    bucket_id = 'apx-clips'
    and owner_id = (select auth.uid())::text
    and exists (
      select 1 from public.apx_clips c
      where c.storage_path = name
        and c.owner_id = (select auth.uid())
        and c.status = 'uploading'
        and c.mime_type = metadata->>'mimetype'
    )
  );

create policy "Players read clips they can view"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'apx-clips'
    and exists (
      select 1 from public.apx_clips c
      where c.storage_path = name
        and c.id::text = split_part(name,'/',2)
        and public.apx_clip_can_view(c.id)
    )
  );

create policy "Clip owners delete their own original videos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'apx-clips'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
