begin;

-- Manual presence preference is private to the account owner. Live session
-- details stay in Supabase Realtime Presence rather than a persistent table.
create table public.apx_presence_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  status text not null default 'online',
  appear_offline boolean not null default false,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint apx_presence_status_valid check (
    status in ('online', 'away', 'looking_for_match', 'in_lobby', 'in_match')
  )
);

alter table public.apx_presence_preferences enable row level security;
revoke all on table public.apx_presence_preferences from public, anon, authenticated;
grant select, insert on table public.apx_presence_preferences to authenticated;
grant update (status, appear_offline) on table public.apx_presence_preferences to authenticated;

create policy "Users can read their own presence preferences"
  on public.apx_presence_preferences for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can create their own presence preferences"
  on public.apx_presence_preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update their own presence preferences"
  on public.apx_presence_preferences for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create function public.touch_apx_presence_preferences()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;
revoke all on function public.touch_apx_presence_preferences() from public, anon, authenticated;
create trigger apx_presence_preferences_touch_updated_at
  before update on public.apx_presence_preferences
  for each row execute function public.touch_apx_presence_preferences();

create function public.create_apx_presence_preferences_for_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.apx_presence_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.create_apx_presence_preferences_for_profile() from public, anon, authenticated;
create trigger profiles_create_apx_presence_preferences
  after insert on public.profiles
  for each row execute function public.create_apx_presence_preferences_for_profile();

insert into public.apx_presence_preferences (user_id)
select p.id from public.profiles p
on conflict (user_id) do nothing;

-- Presence payloads are ephemeral and keyed by user, allowing multiple tabs
-- to contribute separate session entries. Only friends/request participants
-- may read them. Hidden users cannot publish or be read through these topics.
create function public.apx_presence_user_from_topic(p_topic text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $function$
declare
  topic_user text;
begin
  if p_topic !~* '^apx-presence:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  topic_user := pg_catalog.substr(p_topic, 14);
  return topic_user::uuid;
exception when invalid_text_representation then
  return null;
end;
$function$;

create function public.can_view_apx_presence(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when auth.uid() is null or p_target_user_id is null then false
    when auth.uid() = p_target_user_id then true
    when exists (
      select 1 from public.apx_presence_preferences p
      where p.user_id = p_target_user_id and p.appear_offline
    ) then false
    when exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p_target_user_id)
         or (b.blocker_id = p_target_user_id and b.blocked_id = auth.uid())
    ) then false
    else exists (
      select 1 from public.friendships f
      where f.user_one_id = least(auth.uid(), p_target_user_id)
        and f.user_two_id = greatest(auth.uid(), p_target_user_id)
    ) or exists (
      select 1 from public.friend_requests r
      where (r.requester_id = auth.uid() and r.recipient_id = p_target_user_id)
         or (r.requester_id = p_target_user_id and r.recipient_id = auth.uid())
    )
  end;
$function$;

create function public.can_publish_apx_presence(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() = p_target_user_id
    and not coalesce((
      select p.appear_offline from public.apx_presence_preferences p
      where p.user_id = auth.uid()
    ), false);
$function$;

revoke all on function public.apx_presence_user_from_topic(text) from public, anon;
revoke all on function public.can_view_apx_presence(uuid) from public, anon;
revoke all on function public.can_publish_apx_presence(uuid) from public, anon;
grant execute on function public.apx_presence_user_from_topic(text) to authenticated;
grant execute on function public.can_view_apx_presence(uuid) to authenticated;
grant execute on function public.can_publish_apx_presence(uuid) to authenticated;

-- Realtime owns RLS on realtime.messages already; add only narrow policies.
create policy "APX friends can read permitted user presence"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'presence'
    and public.can_view_apx_presence(public.apx_presence_user_from_topic(realtime.topic()))
  );

create policy "APX users can publish only their visible presence"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and public.can_publish_apx_presence(public.apx_presence_user_from_topic(realtime.topic()))
  );

-- Private per-user channel authorization; table RLS controls actual row access.
create policy "APX users can join their own notification topic"
  on realtime.messages for select to authenticated
  using (realtime.topic() = 'apx-user-notifications:' || (select auth.uid())::text);
create policy "APX users can join their own account event topic"
  on realtime.messages for select to authenticated
  using (realtime.topic() = 'apx-user-events:' || (select auth.uid())::text);

-- Notification history contains social events now and leaves room for later
-- message/community kinds. The unique event key prevents duplicate rows.
create table public.apx_notifications (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  kind text not null,
  event_id uuid not null,
  created_at timestamptz not null default pg_catalog.now(),
  read_at timestamptz,
  dismissed_at timestamptz,
  constraint apx_notifications_kind_valid check (
    kind in ('friend_request_received', 'friend_request_accepted', 'message', 'community')
  ),
  constraint apx_notifications_event_unique unique (recipient_id, kind, event_id)
);

create index apx_notifications_recipient_history
  on public.apx_notifications (recipient_id, created_at desc);
create index apx_notifications_unread
  on public.apx_notifications (recipient_id, created_at desc)
  where read_at is null and dismissed_at is null;

alter table public.apx_notifications enable row level security;
revoke all on table public.apx_notifications from public, anon, authenticated;
grant select (id, recipient_id, actor_id, kind, event_id, created_at, read_at, dismissed_at)
  on public.apx_notifications to authenticated;
grant update (read_at, dismissed_at) on public.apx_notifications to authenticated;

create policy "Users can read only their own notifications"
  on public.apx_notifications for select to authenticated
  using ((select auth.uid()) = recipient_id);
create policy "Users can update only their own notification state"
  on public.apx_notifications for update to authenticated
  using ((select auth.uid()) = recipient_id)
  with check ((select auth.uid()) = recipient_id);

create function public.notify_apx_friend_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
  values (new.recipient_id, new.requester_id, 'friend_request_received', new.id)
  on conflict (recipient_id, kind, event_id) do nothing;
  return new;
end;
$function$;

create function public.notify_apx_friend_request_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  request_row public.friend_requests%rowtype;
begin
  select r.* into request_row
  from public.friend_requests r
  where r.requester_id in (new.user_one_id, new.user_two_id)
    and r.recipient_id in (new.user_one_id, new.user_two_id)
    and r.requester_id <> r.recipient_id
  order by r.created_at desc
  limit 1;

  if found then
    insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
    values (request_row.requester_id, request_row.recipient_id, 'friend_request_accepted', request_row.id)
    on conflict (recipient_id, kind, event_id) do nothing;
  end if;
  return new;
end;
$function$;

revoke all on function public.notify_apx_friend_request() from public, anon, authenticated;
revoke all on function public.notify_apx_friend_request_accepted() from public, anon, authenticated;
create trigger friend_requests_create_apx_notification
  after insert on public.friend_requests
  for each row execute function public.notify_apx_friend_request();
create trigger friendships_create_apx_accepted_notification
  after insert on public.friendships
  for each row execute function public.notify_apx_friend_request_accepted();

-- Backfill notifications for requests that are pending when this migration runs.
insert into public.apx_notifications (recipient_id, actor_id, kind, event_id, created_at)
select r.recipient_id, r.requester_id, 'friend_request_received', r.id, r.created_at
from public.friend_requests r
on conflict (recipient_id, kind, event_id) do nothing;

-- Add only required tables to Supabase's publication, idempotently.
do $publication$
declare
  table_name text;
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array[
      'apx_notifications',
      'apx_presence_preferences',
      'friend_requests',
      'friendships'
    ] loop
      if not exists (
        select 1 from pg_catalog.pg_publication_tables p
        where p.pubname = 'supabase_realtime'
          and p.schemaname = 'public'
          and p.tablename = table_name
      ) then
        execute pg_catalog.format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end;
$publication$;

commit;
