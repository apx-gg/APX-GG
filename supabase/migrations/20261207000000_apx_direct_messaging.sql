begin;

-- Direct messaging reuses profiles, friendships, blocks, notifications, and
-- Supabase Realtime already installed for APX Social.
create table public.apx_direct_conversations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_one_id uuid not null references public.profiles (id) on delete cascade,
  user_two_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint apx_direct_conversations_pair_order check (user_one_id < user_two_id),
  constraint apx_direct_conversations_pair_unique unique (user_one_id, user_two_id)
);

create index apx_direct_conversations_user_two_updated
  on public.apx_direct_conversations (user_two_id, updated_at desc);
create index apx_direct_conversations_user_one_updated
  on public.apx_direct_conversations (user_one_id, updated_at desc);

alter table public.apx_direct_conversations enable row level security;
revoke all on table public.apx_direct_conversations from public, anon, authenticated;
grant select on public.apx_direct_conversations to authenticated;
create policy "Participants can read their direct conversations"
  on public.apx_direct_conversations for select to authenticated
  using ((select auth.uid()) in (user_one_id, user_two_id));

create table public.apx_direct_messages (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.apx_direct_conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '',
  attachment_path text,
  attachment_mime text,
  attachment_name text,
  attachment_size bigint,
  reply_to_id uuid,
  created_at timestamptz not null default pg_catalog.now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  constraint apx_direct_messages_id_conversation_unique unique (id, conversation_id),
  constraint apx_direct_messages_reply_same_conversation
    foreign key (reply_to_id, conversation_id)
    references public.apx_direct_messages (id, conversation_id) on delete set null (reply_to_id),
  constraint apx_direct_messages_body_length check (pg_catalog.char_length(body) <= 10000),
  constraint apx_direct_messages_has_content check (
    deleted_at is not null or pg_catalog.char_length(pg_catalog.btrim(body)) > 0 or attachment_path is not null
  ),
  constraint apx_direct_messages_attachment_complete check (
    (attachment_path is null and attachment_mime is null and attachment_name is null and attachment_size is null)
    or (attachment_path is not null and attachment_mime is not null and attachment_name is not null and attachment_size > 0)
  )
);

create index apx_direct_messages_history
  on public.apx_direct_messages (conversation_id, created_at desc);
create index apx_direct_messages_sender
  on public.apx_direct_messages (sender_id, created_at desc);
create unique index apx_direct_messages_attachment_unique
  on public.apx_direct_messages (attachment_path)
  where attachment_path is not null;

alter table public.apx_direct_messages enable row level security;
revoke all on table public.apx_direct_messages from public, anon, authenticated;
grant select on public.apx_direct_messages to authenticated;
create policy "Conversation participants can read messages"
  on public.apx_direct_messages for select to authenticated
  using (exists (
    select 1 from public.apx_direct_conversations c
    where c.id = conversation_id
      and (select auth.uid()) in (c.user_one_id, c.user_two_id)
  ));

create table public.apx_direct_message_reactions (
  message_id uuid not null references public.apx_direct_messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint apx_direct_message_reactions_pkey primary key (message_id, user_id, emoji),
  constraint apx_direct_message_reactions_emoji_length check (
    pg_catalog.char_length(emoji) between 1 and 16 and emoji !~ '[[:space:]]'
  )
);

create index apx_direct_message_reactions_message
  on public.apx_direct_message_reactions (message_id);

-- RLS policies must see blocks on either side while the block table itself
-- intentionally exposes only the caller's own block list.
create function public.apx_direct_pair_is_blocked(p_user_one_id uuid, p_user_two_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when (select auth.uid()) is null
      or (select auth.uid()) not in (p_user_one_id, p_user_two_id) then false
    else exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = p_user_one_id and b.blocked_id = p_user_two_id)
         or (b.blocker_id = p_user_two_id and b.blocked_id = p_user_one_id)
    )
  end;
$function$;
revoke all on function public.apx_direct_pair_is_blocked(uuid,uuid) from public, anon;
grant execute on function public.apx_direct_pair_is_blocked(uuid,uuid) to authenticated;

alter table public.apx_direct_message_reactions enable row level security;
revoke all on table public.apx_direct_message_reactions from public, anon, authenticated;
grant select on public.apx_direct_message_reactions to authenticated;
grant insert (message_id, user_id, emoji) on public.apx_direct_message_reactions to authenticated;
grant delete on public.apx_direct_message_reactions to authenticated;
create policy "Participants can read message reactions"
  on public.apx_direct_message_reactions for select to authenticated
  using (exists (
    select 1 from public.apx_direct_messages m
    join public.apx_direct_conversations c on c.id = m.conversation_id
    where m.id = message_id and (select auth.uid()) in (c.user_one_id, c.user_two_id)
  ));
create policy "Users can react as themselves in unblocked conversations"
  on public.apx_direct_message_reactions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.apx_direct_messages m
      join public.apx_direct_conversations c on c.id = m.conversation_id
      where m.id = message_id
        and (select auth.uid()) in (c.user_one_id, c.user_two_id)
        and not public.apx_direct_pair_is_blocked(c.user_one_id, c.user_two_id)
    )
  );
create policy "Users can remove their own message reactions"
  on public.apx_direct_message_reactions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Channel authorization is scoped to an existing conversation participant.
create function public.can_access_apx_direct_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.apx_direct_conversations c
    where p_topic = 'apx-direct:' || c.id::text
      and (select auth.uid()) in (c.user_one_id, c.user_two_id)
  );
$function$;
revoke all on function public.can_access_apx_direct_topic(text) from public, anon;
grant execute on function public.can_access_apx_direct_topic(text) to authenticated;
create policy "Conversation participants can join direct message channels"
  on realtime.messages for select to authenticated
  using (public.can_access_apx_direct_topic(realtime.topic()));

create function public.get_or_create_apx_direct_conversation(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  first_id uuid;
  second_id uuid;
  conversation_id uuid;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if p_other_user_id is null or p_other_user_id = caller_id then
    raise exception using errcode = '22023', message = 'Choose another player';
  end if;
  first_id := least(caller_id, p_other_user_id);
  second_id := greatest(caller_id, p_other_user_id);

  if exists (select 1 from public.user_blocks b where
    (b.blocker_id = caller_id and b.blocked_id = p_other_user_id)
    or (b.blocker_id = p_other_user_id and b.blocked_id = caller_id)) then
    raise exception using errcode = '42501', message = 'Messaging is unavailable for this player';
  end if;
  if not exists (select 1 from public.friendships f where f.user_one_id = first_id and f.user_two_id = second_id) then
    raise exception using errcode = '42501', message = 'You can message APX friends only';
  end if;

  insert into public.apx_direct_conversations (user_one_id, user_two_id)
  values (first_id, second_id)
  on conflict (user_one_id, user_two_id) do nothing;
  select c.id into conversation_id from public.apx_direct_conversations c
    where c.user_one_id = first_id and c.user_two_id = second_id;
  return conversation_id;
end;
$function$;

create function public.send_apx_direct_message(
  p_conversation_id uuid,
  p_body text,
  p_reply_to_id uuid default null,
  p_attachment_path text default null,
  p_attachment_mime text default null,
  p_attachment_name text default null,
  p_attachment_size bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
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
    where c.id = p_conversation_id and caller_id in (c.user_one_id, c.user_two_id) for update;
  if not found then raise exception using errcode = '42501', message = 'Conversation is unavailable'; end if;
  if exists (select 1 from public.user_blocks b where
    (b.blocker_id = conversation_row.user_one_id and b.blocked_id = conversation_row.user_two_id)
    or (b.blocker_id = conversation_row.user_two_id and b.blocked_id = conversation_row.user_one_id)) then
    raise exception using errcode = '42501', message = 'Messaging is unavailable for this player';
  end if;
  if p_reply_to_id is not null and not exists (
    select 1 from public.apx_direct_messages m where m.id = p_reply_to_id and m.conversation_id = p_conversation_id
  ) then raise exception using errcode = '22023', message = 'Reply target is unavailable'; end if;
  if pg_catalog.char_length(clean_body) > 10000 then raise exception using errcode = '22023', message = 'Message is too long'; end if;

  if p_attachment_path is not null then
    if p_attachment_path !~ ('^' || p_conversation_id::text || '/' || caller_id::text || '/[0-9a-f-]+\.(jpg|jpeg|png|webp|mp4|webm|pdf|txt|zip)$') then
      raise exception using errcode = '22023', message = 'Attachment path is invalid';
    end if;
    if p_attachment_mime in ('image/jpeg','image/png','image/webp') then
      if p_attachment_size is null or p_attachment_size > 10485760 then raise exception using errcode = '22023', message = 'Images must be 10 MiB or smaller'; end if;
    elsif p_attachment_mime in ('video/mp4','video/webm') then
      if p_attachment_size is null or p_attachment_size > 104857600 then raise exception using errcode = '22023', message = 'Gameplay clips must be 100 MiB or smaller'; end if;
    elsif p_attachment_mime in ('application/pdf','text/plain','application/zip') then
      if p_attachment_size is null or p_attachment_size > 26214400 then raise exception using errcode = '22023', message = 'Files must be 25 MiB or smaller'; end if;
    else raise exception using errcode = '22023', message = 'This attachment type is not supported'; end if;
    if p_attachment_name is null or pg_catalog.char_length(p_attachment_name) > 180 then raise exception using errcode = '22023', message = 'Attachment filename is invalid'; end if;
    select o.metadata into stored_file_metadata
      from storage.objects o
      where o.bucket_id = 'apx-message-attachments' and o.name = p_attachment_path;
    if not found
      or coalesce(stored_file_metadata->>'mimetype', '') <> p_attachment_mime
      or coalesce((stored_file_metadata->>'size')::bigint, -1) <> p_attachment_size then
      raise exception using errcode = '22023', message = 'Uploaded attachment metadata does not match the message';
    end if;
  elsif p_attachment_mime is not null or p_attachment_name is not null or p_attachment_size is not null then
    raise exception using errcode = '22023', message = 'Attachment details are incomplete';
  end if;

  if clean_body = '' and p_attachment_path is null then raise exception using errcode = '22023', message = 'Write a message or attach a file'; end if;
  insert into public.apx_direct_messages (
    conversation_id, sender_id, body, reply_to_id,
    attachment_path, attachment_mime, attachment_name, attachment_size
  ) values (
    p_conversation_id, caller_id, clean_body, p_reply_to_id,
    p_attachment_path, p_attachment_mime, p_attachment_name, p_attachment_size
  ) returning id into message_id;
  update public.apx_direct_conversations set updated_at = pg_catalog.now() where id = p_conversation_id;
  return message_id;
end;
$function$;

create function public.edit_apx_direct_message(p_message_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  clean_body text := pg_catalog.btrim(coalesce(p_body, ''));
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if clean_body = '' or pg_catalog.char_length(clean_body) > 10000 then
    raise exception using errcode = '22023', message = 'Message text is invalid';
  end if;
  update public.apx_direct_messages m set body = clean_body, edited_at = pg_catalog.now()
  where m.id = p_message_id and m.sender_id = caller_id and m.deleted_at is null
    and exists (select 1 from public.apx_direct_conversations c where c.id = m.conversation_id
      and not exists (select 1 from public.user_blocks b where
        (b.blocker_id = c.user_one_id and b.blocked_id = c.user_two_id)
        or (b.blocker_id = c.user_two_id and b.blocked_id = c.user_one_id)));
  if not found then raise exception using errcode = '42501', message = 'Message cannot be edited'; end if;
end;
$function$;

create function public.delete_apx_direct_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  update public.apx_direct_messages m set
    body = '', attachment_path = null, attachment_mime = null,
    attachment_name = null, attachment_size = null,
    deleted_at = pg_catalog.now(), edited_at = null
  where m.id = p_message_id and m.sender_id = auth.uid() and m.deleted_at is null;
  if not found then raise exception using errcode = '42501', message = 'Message cannot be deleted'; end if;
end;
$function$;

revoke all on function public.get_or_create_apx_direct_conversation(uuid) from public, anon;
revoke all on function public.send_apx_direct_message(uuid,text,uuid,text,text,text,bigint) from public, anon;
revoke all on function public.edit_apx_direct_message(uuid,text) from public, anon;
revoke all on function public.delete_apx_direct_message(uuid) from public, anon;
grant execute on function public.get_or_create_apx_direct_conversation(uuid) to authenticated;
grant execute on function public.send_apx_direct_message(uuid,text,uuid,text,text,text,bigint) to authenticated;
grant execute on function public.edit_apx_direct_message(uuid,text) to authenticated;
grant execute on function public.delete_apx_direct_message(uuid) to authenticated;

-- The existing apx_notifications table already supports kind='message'.
create function public.notify_apx_direct_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  recipient uuid;
begin
  select case when c.user_one_id = new.sender_id then c.user_two_id else c.user_one_id end
    into recipient from public.apx_direct_conversations c where c.id = new.conversation_id;
  insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
  values (recipient, new.sender_id, 'message', new.id)
  on conflict (recipient_id, kind, event_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.notify_apx_direct_message() from public, anon, authenticated;
create trigger apx_direct_messages_create_notification
  after insert on public.apx_direct_messages
  for each row execute function public.notify_apx_direct_message();

do $bucket_guard$
declare
  existing_bucket storage.buckets%rowtype;
  expected_types text[] := array[
    'image/jpeg','image/png','image/webp','video/mp4','video/webm',
    'application/pdf','text/plain','application/zip'
  ];
begin
  select * into existing_bucket from storage.buckets where id = 'apx-message-attachments';
  if found and (
    existing_bucket.public
    or existing_bucket.file_size_limit is distinct from 104857600
    or existing_bucket.allowed_mime_types is distinct from expected_types
  ) then
    raise exception 'The apx-message-attachments bucket already exists with different settings; review it before applying this migration.';
  end if;
end;
$bucket_guard$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'apx-message-attachments', 'apx-message-attachments', false, 104857600,
  array['image/jpeg','image/png','image/webp','video/mp4','video/webm','application/pdf','text/plain','application/zip']
)
on conflict (id) do nothing;

create policy "Conversation participants can read direct message attachments"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'apx-message-attachments'
    and exists (
      select 1 from public.apx_direct_conversations c
      where c.id::text = (storage.foldername(name))[1]
        and (select auth.uid()) in (c.user_one_id, c.user_two_id)
    )
  );
create policy "Users can upload attachments to their own conversation folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'apx-message-attachments'
    and (storage.foldername(name))[2] = (select auth.uid())::text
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
    and exists (
      select 1 from public.apx_direct_conversations c
      where c.id::text = (storage.foldername(name))[1]
        and (select auth.uid()) in (c.user_one_id, c.user_two_id)
        and not public.apx_direct_pair_is_blocked(c.user_one_id, c.user_two_id)
    )
  );
create policy "Users can replace their own direct message attachments"
  on storage.objects for update to authenticated
  using (bucket_id = 'apx-message-attachments' and (storage.foldername(name))[2] = (select auth.uid())::text)
  with check (
    bucket_id = 'apx-message-attachments'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and exists (
      select 1 from public.apx_direct_conversations c
      where c.id::text = (storage.foldername(name))[1]
        and (select auth.uid()) in (c.user_one_id, c.user_two_id)
        and not public.apx_direct_pair_is_blocked(c.user_one_id, c.user_two_id)
    )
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
create policy "Users can delete their own direct message attachments"
  on storage.objects for delete to authenticated
  using (bucket_id = 'apx-message-attachments' and (storage.foldername(name))[2] = (select auth.uid())::text);

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'apx_direct_messages') then
      alter publication supabase_realtime add table public.apx_direct_messages;
    end if;
    if not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'apx_direct_message_reactions') then
      alter publication supabase_realtime add table public.apx_direct_message_reactions;
    end if;
  end if;
end;
$publication$;

commit;
