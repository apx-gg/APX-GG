begin;

-- Each participant owns their own nickname and mute preference for a thread.
create table public.apx_direct_conversation_preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.apx_direct_conversations (id) on delete cascade,
  nickname text,
  muted_until timestamptz,
  hidden_at timestamptz,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint apx_direct_conversation_preferences_pkey primary key (user_id, conversation_id),
  constraint apx_direct_conversation_preferences_nickname_length check (
    nickname is null or pg_catalog.char_length(pg_catalog.btrim(nickname)) between 1 and 32
  )
);

alter table public.apx_direct_conversation_preferences enable row level security;
revoke all on table public.apx_direct_conversation_preferences from public, anon, authenticated;
grant select on public.apx_direct_conversation_preferences to authenticated;
grant insert (user_id, conversation_id, nickname, muted_until, hidden_at) on public.apx_direct_conversation_preferences to authenticated;
grant update (nickname, muted_until, hidden_at, updated_at) on public.apx_direct_conversation_preferences to authenticated;

create policy "Users can read their own direct conversation preferences"
  on public.apx_direct_conversation_preferences for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_access_apx_direct_topic('apx-direct:' || conversation_id::text)
  );
create policy "Users can create their own direct conversation preferences"
  on public.apx_direct_conversation_preferences for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.can_access_apx_direct_topic('apx-direct:' || conversation_id::text)
  );
create policy "Users can update their own direct conversation preferences"
  on public.apx_direct_conversation_preferences for update to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_access_apx_direct_topic('apx-direct:' || conversation_id::text)
  )
  with check (
    user_id = (select auth.uid())
    and public.can_access_apx_direct_topic('apx-direct:' || conversation_id::text)
  );

create table public.apx_direct_message_pins (
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.apx_direct_conversations (id) on delete cascade,
  message_id uuid not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint apx_direct_message_pins_pkey primary key (user_id, message_id),
  constraint apx_direct_message_pins_message_same_conversation
    foreign key (message_id, conversation_id)
    references public.apx_direct_messages (id, conversation_id) on delete cascade
);
create index apx_direct_message_pins_conversation on public.apx_direct_message_pins (user_id, conversation_id, created_at desc);

alter table public.apx_direct_message_pins enable row level security;
revoke all on table public.apx_direct_message_pins from public, anon, authenticated;
grant select, delete on public.apx_direct_message_pins to authenticated;
grant insert (user_id, conversation_id, message_id) on public.apx_direct_message_pins to authenticated;

create policy "Users can read their own pins in accessible conversations"
  on public.apx_direct_message_pins for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_access_apx_direct_topic('apx-direct:' || conversation_id::text)
  );
create policy "Users can pin messages in accessible conversations"
  on public.apx_direct_message_pins for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.can_access_apx_direct_topic('apx-direct:' || conversation_id::text)
  );
create policy "Users can unpin their own messages"
  on public.apx_direct_message_pins for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_access_apx_direct_topic('apx-direct:' || conversation_id::text)
  );

-- Muted message notifications are not inserted; message delivery itself is unchanged.
create or replace function public.notify_apx_direct_message()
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

  if not exists (
    select 1 from public.apx_direct_conversation_preferences p
    where p.user_id = recipient
      and p.conversation_id = new.conversation_id
      and p.muted_until > pg_catalog.now()
  ) then
    insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
    values (recipient, new.sender_id, 'message', new.id)
    on conflict (recipient_id, kind, event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.notify_apx_direct_message() from public, anon, authenticated;

commit;
