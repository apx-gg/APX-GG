begin;

-- Group chats extend the existing message tables so reactions, attachments,
-- pins, unread notifications, and Realtime continue to use one message model.
alter table public.apx_direct_conversations
  add column conversation_type text not null default 'direct',
  add column title text;
alter table public.apx_direct_conversations
  add constraint apx_direct_conversations_type_valid check (conversation_type in ('direct', 'group')),
  add constraint apx_direct_conversations_title_length check (title is null or char_length(btrim(title)) between 1 and 48);
alter table public.apx_direct_conversations drop constraint apx_direct_conversations_pair_unique;
create unique index apx_direct_conversations_direct_pair_unique
  on public.apx_direct_conversations (user_one_id, user_two_id)
  where conversation_type = 'direct';

create table public.apx_direct_conversation_members (
  conversation_id uuid not null references public.apx_direct_conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  added_by uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default pg_catalog.now(),
  constraint apx_direct_conversation_members_pkey primary key (conversation_id, user_id)
);
create index apx_direct_conversation_members_user on public.apx_direct_conversation_members (user_id, conversation_id);
alter table public.apx_direct_conversation_members enable row level security;
revoke all on table public.apx_direct_conversation_members from public, anon, authenticated;
grant select on public.apx_direct_conversation_members to authenticated;

create or replace function public.apx_direct_conversation_member(p_conversation_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select p_user_id = (select auth.uid()) and exists (
    select 1 from public.apx_direct_conversations c
    where c.id = p_conversation_id
      and (
        (c.conversation_type = 'direct' and p_user_id in (c.user_one_id, c.user_two_id))
        or (c.conversation_type = 'group' and exists (
          select 1 from public.apx_direct_conversation_members cm
          where cm.conversation_id = c.id and cm.user_id = p_user_id
        ))
      )
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = p_user_id and b.blocked_id in (
          select case when c.conversation_type = 'direct'
            then case when c.user_one_id = p_user_id then c.user_two_id else c.user_one_id end
            else cm.user_id end
          from public.apx_direct_conversation_members cm
          where cm.conversation_id = c.id and cm.user_id <> p_user_id
          union all
          select case when c.user_one_id = p_user_id then c.user_two_id else c.user_one_id end
          where c.conversation_type = 'direct'
        )) or (b.blocked_id = p_user_id and b.blocker_id in (
          select case when c.conversation_type = 'direct'
            then case when c.user_one_id = p_user_id then c.user_two_id else c.user_one_id end
            else cm.user_id end
          from public.apx_direct_conversation_members cm
          where cm.conversation_id = c.id and cm.user_id <> p_user_id
          union all
          select case when c.user_one_id = p_user_id then c.user_two_id else c.user_one_id end
          where c.conversation_type = 'direct'
        ))
      )
  );
$function$;
revoke all on function public.apx_direct_conversation_member(uuid,uuid) from public, anon;
grant execute on function public.apx_direct_conversation_member(uuid,uuid) to authenticated;

create policy "Members can read group conversation participants"
  on public.apx_direct_conversation_members for select to authenticated
  using (public.apx_direct_conversation_member(conversation_id));

drop policy "Participants can read their direct conversations" on public.apx_direct_conversations;
create policy "Participants can read their conversations"
  on public.apx_direct_conversations for select to authenticated
  using (public.apx_direct_conversation_member(id));

drop policy "Conversation participants can read messages" on public.apx_direct_messages;
create policy "Conversation participants can read messages"
  on public.apx_direct_messages for select to authenticated
  using (public.apx_direct_conversation_member(conversation_id));

drop policy "Participants can read message reactions" on public.apx_direct_message_reactions;
drop policy "Users can react as themselves in unblocked conversations" on public.apx_direct_message_reactions;
create policy "Participants can read message reactions"
  on public.apx_direct_message_reactions for select to authenticated
  using (exists (select 1 from public.apx_direct_messages m
    where m.id = message_id and public.apx_direct_conversation_member(m.conversation_id)));
create policy "Users can react as themselves in unblocked conversations"
  on public.apx_direct_message_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.apx_direct_messages m
    where m.id = message_id and public.apx_direct_conversation_member(m.conversation_id)
  ));

create or replace function public.can_access_apx_direct_topic(p_topic text)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select exists (select 1 from public.apx_direct_conversations c
    where p_topic = 'apx-direct:' || c.id::text
      and public.apx_direct_conversation_member(c.id));
$function$;
revoke all on function public.can_access_apx_direct_topic(text) from public, anon;
grant execute on function public.can_access_apx_direct_topic(text) to authenticated;

create or replace function public.get_or_create_apx_direct_conversation(p_other_user_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  first_id uuid;
  second_id uuid;
  result_id uuid;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if p_other_user_id is null or p_other_user_id = caller_id then raise exception using errcode = '22023', message = 'Choose another player'; end if;
  first_id := least(caller_id, p_other_user_id); second_id := greatest(caller_id, p_other_user_id);
  if exists (select 1 from public.user_blocks b where (b.blocker_id = caller_id and b.blocked_id = p_other_user_id) or (b.blocker_id = p_other_user_id and b.blocked_id = caller_id)) then
    raise exception using errcode = '42501', message = 'Messaging is unavailable for this player';
  end if;
  if not exists (select 1 from public.friendships f where f.user_one_id = first_id and f.user_two_id = second_id) then
    raise exception using errcode = '42501', message = 'You can message APX friends only';
  end if;
  insert into public.apx_direct_conversations (user_one_id, user_two_id, conversation_type)
    values (first_id, second_id, 'direct')
    on conflict (user_one_id, user_two_id) where conversation_type = 'direct' do nothing;
  select c.id into result_id from public.apx_direct_conversations c
    where c.user_one_id = first_id and c.user_two_id = second_id and c.conversation_type = 'direct';
  return result_id;
end;
$function$;
revoke all on function public.get_or_create_apx_direct_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_apx_direct_conversation(uuid) to authenticated;

create function public.create_apx_group_conversation(p_member_ids uuid[], p_title text default null)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  distinct_ids uuid[];
  first_friend uuid;
  first_id uuid;
  second_id uuid;
  conversation_id uuid;
  clean_title text := nullif(pg_catalog.btrim(coalesce(p_title, '')), '');
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select coalesce(array_agg(x order by x), '{}'::uuid[]) into distinct_ids
    from (select distinct unnest(coalesce(p_member_ids, '{}'::uuid[])) as x) ids
    where x is not null and x <> caller_id;
  if pg_catalog.cardinality(distinct_ids) < 2 or pg_catalog.cardinality(distinct_ids) > 49 then
    raise exception using errcode = '22023', message = 'Select between 2 and 49 friends for a group chat';
  end if;
  if clean_title is not null and pg_catalog.char_length(clean_title) > 48 then
    raise exception using errcode = '22023', message = 'Group name must be 48 characters or fewer';
  end if;
  if exists (
    select 1 from pg_catalog.unnest(distinct_ids) target(id)
    where not exists (select 1 from public.friendships f
      where f.user_one_id = least(caller_id, target.id) and f.user_two_id = greatest(caller_id, target.id))
      or exists (select 1 from public.user_blocks b where
        (b.blocker_id = caller_id and b.blocked_id = target.id) or (b.blocker_id = target.id and b.blocked_id = caller_id))
  ) then raise exception using errcode = '42501', message = 'Every selected player must be an unblocked APX friend'; end if;
  if exists (
    select 1 from public.user_blocks b
    where b.blocker_id in (select caller_id union select pg_catalog.unnest(distinct_ids))
      and b.blocked_id in (select caller_id union select pg_catalog.unnest(distinct_ids))
  ) then raise exception using errcode = '42501', message = 'A group cannot include players who have blocked each other'; end if;

  first_friend := distinct_ids[1];
  first_id := least(caller_id, first_friend); second_id := greatest(caller_id, first_friend);
  insert into public.apx_direct_conversations (user_one_id, user_two_id, conversation_type, title)
    values (first_id, second_id, 'group', clean_title) returning id into conversation_id;
  insert into public.apx_direct_conversation_members (conversation_id, user_id, added_by)
    select conversation_id, member_id, caller_id from (
      select caller_id as member_id union select pg_catalog.unnest(distinct_ids)
    ) members;
  return conversation_id;
end;
$function$;
revoke all on function public.create_apx_group_conversation(uuid[],text) from public, anon;
grant execute on function public.create_apx_group_conversation(uuid[],text) to authenticated;

create or replace function public.send_apx_direct_message(
  p_conversation_id uuid, p_body text, p_reply_to_id uuid default null,
  p_attachment_path text default null, p_attachment_mime text default null,
  p_attachment_name text default null, p_attachment_size bigint default null
) returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  conversation_row public.apx_direct_conversations%rowtype;
  message_id uuid;
  stored_file_metadata jsonb;
  clean_body text := pg_catalog.btrim(coalesce(p_body, ''));
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select c.* into conversation_row from public.apx_direct_conversations c
    where c.id = p_conversation_id and public.apx_direct_conversation_member(c.id) for update;
  if not found then raise exception using errcode = '42501', message = 'Conversation is unavailable'; end if;
  if p_reply_to_id is not null and not exists (select 1 from public.apx_direct_messages m where m.id = p_reply_to_id and m.conversation_id = p_conversation_id) then
    raise exception using errcode = '22023', message = 'Reply target is unavailable';
  end if;
  if pg_catalog.char_length(clean_body) > 10000 then raise exception using errcode = '22023', message = 'Message is too long'; end if;
  if p_attachment_path is not null then
    if p_attachment_path !~ ('^' || p_conversation_id::text || '/' || caller_id::text || '/[0-9a-f-]+\.(jpg|jpeg|png|webp|mp4|webm|pdf|txt|zip)$') then raise exception using errcode = '22023', message = 'Attachment path is invalid'; end if;
    if p_attachment_mime in ('image/jpeg','image/png','image/webp') then
      if p_attachment_size is null or p_attachment_size > 10485760 then raise exception using errcode = '22023', message = 'Images must be 10 MiB or smaller'; end if;
    elsif p_attachment_mime in ('video/mp4','video/webm') then
      if p_attachment_size is null or p_attachment_size > 104857600 then raise exception using errcode = '22023', message = 'Gameplay clips must be 100 MiB or smaller'; end if;
    elsif p_attachment_mime in ('application/pdf','text/plain','application/zip') then
      if p_attachment_size is null or p_attachment_size > 26214400 then raise exception using errcode = '22023', message = 'Files must be 25 MiB or smaller'; end if;
    else raise exception using errcode = '22023', message = 'This attachment type is not supported'; end if;
    if p_attachment_name is null or pg_catalog.char_length(p_attachment_name) > 180 then raise exception using errcode = '22023', message = 'Attachment filename is invalid'; end if;
    select o.metadata into stored_file_metadata from storage.objects o where o.bucket_id = 'apx-message-attachments' and o.name = p_attachment_path;
    if not found or coalesce(stored_file_metadata->>'mimetype', '') <> p_attachment_mime or coalesce((stored_file_metadata->>'size')::bigint, -1) <> p_attachment_size then
      raise exception using errcode = '22023', message = 'Uploaded attachment metadata does not match the message';
    end if;
  elsif p_attachment_mime is not null or p_attachment_name is not null or p_attachment_size is not null then
    raise exception using errcode = '22023', message = 'Attachment details are incomplete';
  end if;
  if clean_body = '' and p_attachment_path is null then raise exception using errcode = '22023', message = 'Write a message or attach a file'; end if;
  insert into public.apx_direct_messages (conversation_id, sender_id, body, reply_to_id, attachment_path, attachment_mime, attachment_name, attachment_size)
    values (p_conversation_id, caller_id, clean_body, p_reply_to_id, p_attachment_path, p_attachment_mime, p_attachment_name, p_attachment_size)
    returning id into message_id;
  update public.apx_direct_conversations set updated_at = pg_catalog.now() where id = p_conversation_id;
  return message_id;
end;
$function$;
revoke all on function public.send_apx_direct_message(uuid,text,uuid,text,text,text,bigint) from public, anon;
grant execute on function public.send_apx_direct_message(uuid,text,uuid,text,text,text,bigint) to authenticated;

create or replace function public.edit_apx_direct_message(p_message_id uuid, p_body text)
returns void language plpgsql security definer set search_path = ''
as $function$
declare caller_id uuid := auth.uid(); clean_body text := pg_catalog.btrim(coalesce(p_body, ''));
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if clean_body = '' or pg_catalog.char_length(clean_body) > 10000 then raise exception using errcode = '22023', message = 'Message text is invalid'; end if;
  update public.apx_direct_messages m set body = clean_body, edited_at = pg_catalog.now()
    where m.id = p_message_id and m.sender_id = caller_id and m.deleted_at is null
      and public.apx_direct_conversation_member(m.conversation_id);
  if not found then raise exception using errcode = '42501', message = 'Message cannot be edited'; end if;
end;
$function$;
revoke all on function public.edit_apx_direct_message(uuid,text) from public, anon;
grant execute on function public.edit_apx_direct_message(uuid,text) to authenticated;

create or replace function public.notify_apx_direct_message()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare recipient uuid;
begin
  for recipient in
    select cm.user_id from public.apx_direct_conversation_members cm
    where cm.conversation_id = new.conversation_id and cm.user_id <> new.sender_id
    union
    select case when c.user_one_id = new.sender_id then c.user_two_id else c.user_one_id end
    from public.apx_direct_conversations c
    where c.id = new.conversation_id and c.conversation_type = 'direct'
  loop
    if not exists (select 1 from public.apx_direct_conversation_preferences p
      where p.user_id = recipient and p.conversation_id = new.conversation_id and p.muted_until > pg_catalog.now()) then
      if not exists (select 1 from public.user_blocks b where
        (b.blocker_id = recipient and b.blocked_id = new.sender_id)
        or (b.blocker_id = new.sender_id and b.blocked_id = recipient)) then
        insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
          values (recipient, new.sender_id, 'message', new.id)
          on conflict (recipient_id, kind, event_id) do nothing;
      end if;
    end if;
  end loop;
  return new;
end;
$function$;
revoke all on function public.notify_apx_direct_message() from public, anon, authenticated;

drop policy "Conversation participants can read direct message attachments" on storage.objects;
drop policy "Users can upload attachments to their own conversation folder" on storage.objects;
drop policy "Users can replace their own direct message attachments" on storage.objects;
drop policy "Users can delete their own direct message attachments" on storage.objects;
create policy "Conversation participants can read direct message attachments"
  on storage.objects for select to authenticated using (
    bucket_id = 'apx-message-attachments'
    and public.apx_direct_conversation_member(((storage.foldername(name))[1])::uuid)
  );
create policy "Users can upload attachments to their own conversation folder"
  on storage.objects for insert to authenticated with check (
    bucket_id = 'apx-message-attachments'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and public.apx_direct_conversation_member(((storage.foldername(name))[1])::uuid)
    and (
      (metadata->>'mimetype' = 'image/jpeg' and name ~* '\.(jpg|jpeg)$' and (metadata->>'size')::bigint <= 10485760)
      or (metadata->>'mimetype' = 'image/png' and name ~* '\.png$' and (metadata->>'size')::bigint <= 10485760)
      or (metadata->>'mimetype' = 'image/webp' and name ~* '\.webp$' and (metadata->>'size')::bigint <= 10485760)
      or (metadata->>'mimetype' = 'video/mp4' and name ~* '\.mp4$' and (metadata->>'size')::bigint <= 104857600)
      or (metadata->>'mimetype' = 'video/webm' and name ~* '\.webm$' and (metadata->>'size')::bigint <= 104857600)
      or (metadata->>'mimetype' = 'application/pdf' and name ~* '\.pdf$' and (metadata->>'size')::bigint <= 26214400)
      or (metadata->>'mimetype' = 'text/plain' and name ~* '\.txt$' and (metadata->>'size')::bigint <= 26214400)
      or (metadata->>'mimetype' = 'application/zip' and name ~* '\.zip$' and (metadata->>'size')::bigint <= 26214400)
    )
  );
create policy "Users can replace their own direct message attachments"
  on storage.objects for update to authenticated
  using (bucket_id = 'apx-message-attachments' and (storage.foldername(name))[2] = (select auth.uid())::text)
  with check (bucket_id = 'apx-message-attachments' and (storage.foldername(name))[2] = (select auth.uid())::text
    and public.apx_direct_conversation_member(((storage.foldername(name))[1])::uuid)
    and (
      (metadata->>'mimetype' = 'image/jpeg' and name ~* '\.(jpg|jpeg)$' and (metadata->>'size')::bigint <= 10485760)
      or (metadata->>'mimetype' = 'image/png' and name ~* '\.png$' and (metadata->>'size')::bigint <= 10485760)
      or (metadata->>'mimetype' = 'image/webp' and name ~* '\.webp$' and (metadata->>'size')::bigint <= 10485760)
      or (metadata->>'mimetype' = 'video/mp4' and name ~* '\.mp4$' and (metadata->>'size')::bigint <= 104857600)
      or (metadata->>'mimetype' = 'video/webm' and name ~* '\.webm$' and (metadata->>'size')::bigint <= 104857600)
      or (metadata->>'mimetype' = 'application/pdf' and name ~* '\.pdf$' and (metadata->>'size')::bigint <= 26214400)
      or (metadata->>'mimetype' = 'text/plain' and name ~* '\.txt$' and (metadata->>'size')::bigint <= 26214400)
      or (metadata->>'mimetype' = 'application/zip' and name ~* '\.zip$' and (metadata->>'size')::bigint <= 26214400)
    ));
create policy "Users can delete their own direct message attachments"
  on storage.objects for delete to authenticated using (
    bucket_id = 'apx-message-attachments' and (storage.foldername(name))[2] = (select auth.uid())::text
  );

commit;
