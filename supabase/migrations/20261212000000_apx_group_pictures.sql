begin;

alter table public.apx_direct_conversations
  add column group_avatar_path text,
  add column delete_after timestamptz;

alter table public.apx_direct_conversation_members
  add column role text not null default 'member',
  add constraint apx_direct_conversation_members_role_valid
    check (role in ('member', 'operator', 'admin'));

-- Existing groups recorded their creator in added_by when their members were
-- first inserted. Keep the original creator as admin and the rest as members.
update public.apx_direct_conversation_members
set role = case when user_id = added_by then 'admin' else 'member' end;
with ranked_members as (
  select conversation_id, user_id, row_number() over (partition by conversation_id order by joined_at, user_id) as member_order
  from public.apx_direct_conversation_members
)
update public.apx_direct_conversation_members m set role = 'admin'
from ranked_members ranked
where ranked.conversation_id = m.conversation_id and ranked.user_id = m.user_id and ranked.member_order = 1
  and not exists (select 1 from public.apx_direct_conversation_members admin_member
    where admin_member.conversation_id = m.conversation_id and admin_member.role = 'admin');

create unique index apx_direct_conversation_one_admin
  on public.apx_direct_conversation_members (conversation_id)
  where role = 'admin';

create function public.set_apx_group_member_initial_role()
returns trigger language plpgsql set search_path = ''
as $function$
begin
  new.role := case when new.user_id = new.added_by then 'admin' else 'member' end;
  return new;
end;
$function$;
create trigger apx_group_member_initial_role
  before insert on public.apx_direct_conversation_members
  for each row execute function public.set_apx_group_member_initial_role();

create or replace function public.apx_group_role(p_conversation_id uuid, p_user_id uuid default auth.uid())
returns text language sql stable security definer set search_path = ''
as $function$
  select m.role from public.apx_direct_conversation_members m
  join public.apx_direct_conversations c on c.id = m.conversation_id
  where m.conversation_id = p_conversation_id and m.user_id = p_user_id
    and c.conversation_type = 'group'
    and public.apx_direct_conversation_member(p_conversation_id, p_user_id)
  limit 1;
$function$;
revoke all on function public.apx_group_role(uuid,uuid) from public, anon;
grant execute on function public.apx_group_role(uuid,uuid) to authenticated;

create function public.add_apx_group_members(p_conversation_id uuid, p_member_ids uuid[])
returns integer language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  caller_role text;
  member_ids uuid[];
  inserted_count integer;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  caller_role := public.apx_group_role(p_conversation_id, caller_id);
  if coalesce(caller_role, '') not in ('admin', 'operator') then
    raise exception using errcode = '42501', message = 'Only an admin or operator can add group members';
  end if;
  if exists (select 1 from public.apx_direct_conversations c where c.id = p_conversation_id and c.delete_after <= pg_catalog.now()) then
    raise exception using errcode = '42501', message = 'This group is scheduled for deletion and can no longer be changed';
  end if;
  select coalesce(array_agg(x order by x), '{}'::uuid[]) into member_ids
  from (select distinct unnest(coalesce(p_member_ids, '{}'::uuid[])) as x) selected
  where x is not null and x <> caller_id
    and not exists (select 1 from public.apx_direct_conversation_members m where m.conversation_id = p_conversation_id and m.user_id = x);
  if pg_catalog.cardinality(member_ids) = 0 then raise exception using errcode = '22023', message = 'Choose at least one new friend'; end if;
  if pg_catalog.cardinality(member_ids) > 49 then raise exception using errcode = '22023', message = 'You can add up to 49 people at once'; end if;

  if exists (
    select 1 from pg_catalog.unnest(member_ids) target(id)
    where not exists (select 1 from public.friendships f where f.user_one_id = least(caller_id, target.id) and f.user_two_id = greatest(caller_id, target.id))
      or exists (select 1 from public.user_blocks b where (b.blocker_id = caller_id and b.blocked_id = target.id) or (b.blocker_id = target.id and b.blocked_id = caller_id))
  ) then raise exception using errcode = '42501', message = 'Every new person must be an unblocked APX friend'; end if;
  if exists (
    select 1 from pg_catalog.unnest(member_ids) target(id)
    cross join public.apx_direct_conversation_members existing
    where existing.conversation_id = p_conversation_id
      and exists (select 1 from public.user_blocks b where (b.blocker_id = target.id and b.blocked_id = existing.user_id) or (b.blocker_id = existing.user_id and b.blocked_id = target.id))
  ) then raise exception using errcode = '42501', message = 'A new person cannot be added while blocked with a group member'; end if;
  if exists (
    select 1 from pg_catalog.unnest(member_ids) as first_member(id)
    cross join pg_catalog.unnest(member_ids) as second_member(id)
    where first_member.id < second_member.id and exists (
      select 1 from public.user_blocks b where (b.blocker_id = first_member.id and b.blocked_id = second_member.id) or (b.blocker_id = second_member.id and b.blocked_id = first_member.id)
    )
  ) then raise exception using errcode = '42501', message = 'New members cannot be blocked with each other'; end if;

  insert into public.apx_direct_conversation_members (conversation_id, user_id, added_by)
  select p_conversation_id, member_id, caller_id from pg_catalog.unnest(member_ids) member_id
  on conflict (conversation_id, user_id) do nothing;
  get diagnostics inserted_count = row_count;
  update public.apx_direct_conversations set delete_after = null where id = p_conversation_id;
  return inserted_count;
end;
$function$;

create function public.remove_apx_group_member(p_conversation_id uuid, p_member_id uuid)
returns timestamptz language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  removed integer;
  remaining_count integer;
  expires_at timestamptz;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if public.apx_group_role(p_conversation_id, caller_id) is distinct from 'admin' then
    raise exception using errcode = '42501', message = 'Only the group admin can remove members';
  end if;
  if p_member_id = caller_id then raise exception using errcode = '22023', message = 'Use Leave group to leave this conversation'; end if;
  delete from public.apx_direct_conversation_members
  where conversation_id = p_conversation_id and user_id = p_member_id;
  get diagnostics removed = row_count;
  if removed = 0 then raise exception using errcode = '22023', message = 'That player is not in this group'; end if;
  select count(*) into remaining_count from public.apx_direct_conversation_members where conversation_id = p_conversation_id;
  if remaining_count <= 1 then expires_at := pg_catalog.now() + interval '2 days'; else expires_at := null; end if;
  update public.apx_direct_conversations set delete_after = expires_at where id = p_conversation_id;
  return expires_at;
end;
$function$;

create function public.leave_apx_group_conversation(p_conversation_id uuid)
returns timestamptz language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  caller_role text;
  next_admin uuid;
  remaining_count integer;
  expires_at timestamptz;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  caller_role := public.apx_group_role(p_conversation_id, caller_id);
  if caller_role is null then raise exception using errcode = '42501', message = 'You are not a member of this group'; end if;
  delete from public.apx_direct_conversation_members where conversation_id = p_conversation_id and user_id = caller_id;
  select count(*) into remaining_count from public.apx_direct_conversation_members where conversation_id = p_conversation_id;
  if caller_role = 'admin' and remaining_count > 0 then
    select user_id into next_admin from public.apx_direct_conversation_members
      where conversation_id = p_conversation_id order by joined_at, user_id limit 1;
    update public.apx_direct_conversation_members set role = 'admin' where conversation_id = p_conversation_id and user_id = next_admin;
  end if;
  if remaining_count <= 1 then expires_at := pg_catalog.now() + interval '2 days'; else expires_at := null; end if;
  update public.apx_direct_conversations set delete_after = expires_at where id = p_conversation_id;
  return expires_at;
end;
$function$;

create function public.set_apx_group_member_role(p_conversation_id uuid, p_member_id uuid, p_role text)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  target_role text;
  next_admin uuid;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if public.apx_group_role(p_conversation_id, caller_id) is distinct from 'admin' then
    raise exception using errcode = '42501', message = 'Only the group admin can change member roles';
  end if;
  if coalesce(p_role, '') not in ('member', 'operator', 'admin') then raise exception using errcode = '22023', message = 'Choose a valid group role'; end if;
  select m.role into target_role
    from public.apx_direct_conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = p_member_id;
  if target_role is null then raise exception using errcode = '22023', message = 'That player is not in this group'; end if;

  if p_role = 'admin' then
    update public.apx_direct_conversation_members set role = 'operator'
      where conversation_id = p_conversation_id and role = 'admin' and user_id <> p_member_id;
  elsif target_role = 'admin' then
    select user_id into next_admin from public.apx_direct_conversation_members
      where conversation_id = p_conversation_id and user_id <> p_member_id order by joined_at, user_id limit 1;
    if next_admin is null then raise exception using errcode = '22023', message = 'A group must always have an admin'; end if;
    update public.apx_direct_conversation_members set role = 'operator' where conversation_id = p_conversation_id and user_id = p_member_id;
    update public.apx_direct_conversation_members set role = 'admin' where conversation_id = p_conversation_id and user_id = next_admin;
  end if;
  update public.apx_direct_conversation_members set role = p_role
    where conversation_id = p_conversation_id and user_id = p_member_id;
end;
$function$;

revoke all on function public.add_apx_group_members(uuid,uuid[]) from public, anon;
revoke all on function public.remove_apx_group_member(uuid,uuid) from public, anon;
revoke all on function public.leave_apx_group_conversation(uuid) from public, anon;
revoke all on function public.set_apx_group_member_role(uuid,uuid,text) from public, anon;
grant execute on function public.add_apx_group_members(uuid,uuid[]) to authenticated;
grant execute on function public.remove_apx_group_member(uuid,uuid) to authenticated;
grant execute on function public.leave_apx_group_conversation(uuid) to authenticated;
grant execute on function public.set_apx_group_member_role(uuid,uuid,text) to authenticated;

create or replace function public.rename_apx_group_conversation(p_conversation_id uuid, p_title text)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  clean_title text := nullif(pg_catalog.btrim(coalesce(p_title, '')), '');
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if coalesce(public.apx_group_role(p_conversation_id, caller_id), '') not in ('admin', 'operator') then
    raise exception using errcode = '42501', message = 'Only an admin or operator can rename this group';
  end if;
  if clean_title is not null and pg_catalog.char_length(clean_title) > 48 then
    raise exception using errcode = '22023', message = 'Group name must be 48 characters or fewer';
  end if;
  update public.apx_direct_conversations set title = clean_title
  where id = p_conversation_id and conversation_type = 'group';
end;
$function$;
revoke all on function public.rename_apx_group_conversation(uuid,text) from public, anon;
grant execute on function public.rename_apx_group_conversation(uuid,text) to authenticated;

do $bucket$
begin
  if exists (
    select 1 from storage.buckets b
    where b.id = 'apx-group-pictures'
      and (b.public is distinct from false
        or b.file_size_limit is distinct from 5242880
        or b.allowed_mime_types is distinct from array['image/jpeg', 'image/png', 'image/webp']::text[])
  ) then
    raise exception 'The existing apx-group-pictures bucket has different settings; review it before applying this migration.';
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('apx-group-pictures', 'apx-group-pictures', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
end;
$bucket$;

create policy "APX group members can view group pictures"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'apx-group-pictures'
    and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
    and exists (
      select 1 from public.apx_direct_conversations c
      where c.id = split_part(name, '/', 1)::uuid
        and c.conversation_type = 'group'
        and public.apx_direct_conversation_member(c.id)
    )
  );

create policy "APX group members can upload their own group pictures"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'apx-group-pictures'
    and name ~* ('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
      || (select auth.uid())::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$')
    and metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
    and coalesce(metadata->>'size', '') ~ '^[0-9]+$'
    and (metadata->>'size')::bigint between 1 and 5242880
    and exists (
      select 1 from public.apx_direct_conversations c
      where c.id = split_part(name, '/', 1)::uuid
        and c.conversation_type = 'group'
        and public.apx_direct_conversation_member(c.id)
    )
    and public.apx_group_role(split_part(name, '/', 1)::uuid) in ('admin', 'operator')
  );

-- Admins and operators may replace or remove the shared picture, but can
-- upload only into their own user-id folder, as enforced above.
create policy "APX group members can remove group pictures"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'apx-group-pictures'
    and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
    and exists (
      select 1 from public.apx_direct_conversations c
      where c.id = split_part(name, '/', 1)::uuid
        and c.conversation_type = 'group'
        and public.apx_direct_conversation_member(c.id)
    )
    and public.apx_group_role(split_part(name, '/', 1)::uuid) in ('admin', 'operator')
  );

create or replace function public.set_apx_group_conversation_avatar(
  p_conversation_id uuid,
  p_object_path text
) returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  previous_path text;
  stored_metadata jsonb;
  stored_mime text;
  stored_size bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if not exists (
    select 1 from public.apx_direct_conversations c
    where c.id = p_conversation_id
      and c.conversation_type = 'group'
      and public.apx_group_role(c.id, caller_id) in ('admin', 'operator')
  ) then
    raise exception using errcode = '42501', message = 'You are not a member of this group';
  end if;

  if p_object_path is not null then
    if p_object_path !~* ('^' || p_conversation_id::text || '/' || caller_id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$') then
      raise exception using errcode = '22023', message = 'Group picture path is invalid';
    end if;
    select o.metadata into stored_metadata
    from storage.objects o
    where o.bucket_id = 'apx-group-pictures' and o.name = p_object_path;
    if not found then
      raise exception using errcode = '22023', message = 'Uploaded group picture was not found';
    end if;
    stored_mime := stored_metadata->>'mimetype';
    if coalesce(stored_metadata->>'size', '') !~ '^[0-9]+$' then
      raise exception using errcode = '22023', message = 'Uploaded group picture metadata is invalid';
    end if;
    stored_size := (stored_metadata->>'size')::bigint;
    if stored_size < 1 or stored_size > 5242880
      or coalesce(stored_mime, '') not in ('image/jpeg', 'image/png', 'image/webp')
      or (stored_mime = 'image/jpeg' and p_object_path !~* '[.](jpg|jpeg)$')
      or (stored_mime = 'image/png' and p_object_path !~* '[.]png$')
      or (stored_mime = 'image/webp' and p_object_path !~* '[.]webp$') then
      raise exception using errcode = '22023', message = 'Uploaded group picture must be JPG, PNG, or WebP up to 5 MiB';
    end if;
  end if;

  select c.group_avatar_path into previous_path
  from public.apx_direct_conversations c
  where c.id = p_conversation_id and c.conversation_type = 'group';
  update public.apx_direct_conversations
  set group_avatar_path = p_object_path
  where id = p_conversation_id and conversation_type = 'group';
  -- Return the old object path for safe cleanup by the client.
  return previous_path;
end;
$function$;

revoke all on function public.set_apx_group_conversation_avatar(uuid, text) from public, anon;
grant execute on function public.set_apx_group_conversation_avatar(uuid, text) to authenticated;

-- The database performs the delayed cleanup even if no member opens APX again.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create function public.purge_expired_apx_group_conversations()
returns integer language plpgsql security definer set search_path = ''
as $function$
declare
  expired record;
  deleted_count integer := 0;
begin
  for expired in
    select c.id from public.apx_direct_conversations c
    where c.conversation_type = 'group' and c.delete_after <= pg_catalog.now()
      and (select count(*) from public.apx_direct_conversation_members m where m.conversation_id = c.id) <= 1
  loop
    delete from public.apx_notifications n
    using public.apx_direct_messages m
    where m.conversation_id = expired.id and n.kind = 'message' and n.event_id = m.id;
    delete from storage.objects
      where bucket_id = 'apx-group-pictures' and name like expired.id::text || '/%';
    delete from storage.objects
      where bucket_id = 'apx-message-attachments' and name like expired.id::text || '/%';
    delete from public.apx_direct_conversations where id = expired.id;
    deleted_count := deleted_count + 1;
  end loop;
  return deleted_count;
end;
$function$;
revoke all on function public.purge_expired_apx_group_conversations() from public, anon, authenticated;

do $schedule$
begin
  if exists (select 1 from cron.job where jobname = 'apx-expire-single-member-groups') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'apx-expire-single-member-groups';
  end if;
  perform cron.schedule(
    'apx-expire-single-member-groups',
    '*/15 * * * *',
    'select public.purge_expired_apx_group_conversations();'
  );
end;
$schedule$;

commit;
