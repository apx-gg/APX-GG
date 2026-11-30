begin;

-- Release records become the shared source for What's New and Developer tools.
create table public.apx_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null unique check (char_length(version) between 1 and 32),
  status text not null default 'draft' check (status in ('draft', 'published')),
  released_at timestamptz,
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'draft' and published_at is null) or (status = 'published' and published_at is not null))
);

create table public.apx_release_items (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.apx_releases(id) on delete cascade,
  item_type text not null check (item_type in ('feature', 'improvement', 'bug_fix', 'known_issue')),
  title text not null check (char_length(title) between 1 and 120),
  summary text not null default '' check (char_length(summary) <= 500),
  how_to_use text[] not null default '{}',
  details text[] not null default '{}',
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index apx_release_items_order on public.apx_release_items(release_id, position);

create table public.apx_developer_activity (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  subject text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index apx_developer_activity_recent on public.apx_developer_activity(created_at desc);

-- Beta accounts are explicitly curated; existing accounts are never silently
-- classified as beta testers and no founder badge is granted by this table.
create table public.apx_beta_testers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Preserve the existing player-facing v0.2 What's New entry in the new source
-- of truth. This is the real APX release already present in the client.
insert into public.apx_releases(version, status, released_at, published_at)
values ('v0.2', 'published', '2026-11-30 05:30:00+00', '2026-11-30 05:30:00+00')
on conflict (version) do nothing;
insert into public.apx_release_items(release_id, item_type, title, summary, how_to_use, details, position)
select r.id, seed.item_type, seed.title, seed.summary, seed.how_to_use, seed.details, seed.position
from public.apx_releases r
cross join (values
  ('feature', 'Voice is live in APX DMs', 'A major APX milestone: jump into a real-time voice call with a friend or bring the whole group together, right from your conversation.', array['Open a direct message or group chat and choose Join voice in the voice controls.', 'Use the controls in the profile panel to mute, deafen, adjust audio devices, or leave the call.']::text[], array['Start a LiveKit-powered call from a one-to-one DM or a group chat.', 'See who joined, who is speaking, and each player’s mute or deafen state.', 'Choose your microphone and speaker devices, then tune their input and output levels.', 'Distinct join and leave pings keep the group in sync; solo-call reminders prevent an empty call from lingering.', 'Mute, deafen, and leave controls each have their own subtle animation and sound.']::text[], 0),
  ('feature', 'Group conversations have more control', 'Start group DMs with friends and manage the conversation together.', array['In Messages, use the new-chat button and select the friends you want in the conversation.', 'Open the group settings to manage its name, picture, people, and roles.', 'Members can submit suggestions for new people; an admin or operator can review them.']::text[], array['Set a group name and picture, invite or remove people, and view the member roster.', 'Admins, operators, and members have different group-management permissions.', 'Members can suggest people to join; an admin or operator reviews each suggestion.', 'Selecting the same group of friends returns you to their existing conversation.']::text[], 1),
  ('feature', 'A more expressive messaging experience', 'APX messages now make room for reactions, real-time activity, and personal touches.', array['Press and hold a message to open its reactions and message actions.', 'Start typing to show your activity to the other people in the conversation.', 'Set a friend nickname from their profile; it stays private to your account.']::text[], array['React to messages, reply, and use message actions from the message menu.', 'Typing indicators work in group chats and show multiple people typing together.', 'Set private friend nicknames that only you see across APX.', 'New message alerts can open the matching conversation directly.']::text[], 2),
  ('feature', 'Make your player profile yours', 'Give friends more context about the player behind the handle.', array['Open Profile Settings to update your picture, banner, bio, and selected games.', 'Use the quick presence control beside your name to switch between Online, Away, and Offline.']::text[], array['Customize your profile picture and banner, add an optional bio, and choose the games shown on your profile.', 'Set Online, Away, or Offline presence, with friend presence updating in real time.', 'Friend nicknames are private to the person who sets them.']::text[], 3),
  ('improvement', 'Voice control sounds follow notification preferences', '', '{}'::text[], '{}'::text[], 4),
  ('improvement', 'Group voice members are shown with a live participant count', '', '{}'::text[], '{}'::text[], 5),
  ('improvement', 'Friend presence supports Online, Away, and Offline states', '', '{}'::text[], '{}'::text[], 6),
  ('improvement', 'Friend request and acceptance notifications open the relevant APX area', '', '{}'::text[], '{}'::text[], 7)
) as seed(item_type, title, summary, how_to_use, details, position)
where r.version = 'v0.2'
  and not exists (select 1 from public.apx_release_items existing where existing.release_id = r.id);

alter table public.apx_releases enable row level security;
alter table public.apx_release_items enable row level security;
alter table public.apx_developer_activity enable row level security;
alter table public.apx_beta_testers enable row level security;
revoke all on public.apx_releases, public.apx_release_items, public.apx_developer_activity, public.apx_beta_testers from public, anon, authenticated;
grant select on public.apx_releases, public.apx_release_items to authenticated;
create policy "Published APX releases are readable"
  on public.apx_releases for select to authenticated
  using (status = 'published' or public.is_apx_feedback_admin());
create policy "Published APX release items are readable"
  on public.apx_release_items for select to authenticated
  using (exists (select 1 from public.apx_releases r where r.id = release_id and (r.status = 'published' or public.is_apx_feedback_admin())));

create or replace function public.admin_apx_developer_metrics()
returns table (
  open_bugs bigint,
  critical_bugs bigint,
  new_suggestions bigint,
  awaiting_review bigint,
  in_progress bigint,
  recently_resolved bigint,
  active_beta_testers bigint,
  current_version text
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  return query
  select
    count(*) filter (where f.kind = 'bug' and f.status not in ('resolved', 'duplicate', 'wont_fix')),
    count(*) filter (where f.kind = 'bug' and f.severity = 'Critical' and f.status not in ('resolved', 'duplicate', 'wont_fix')),
    count(*) filter (where f.kind = 'idea' and f.status = 'submitted' and f.merged_into is null),
    count(*) filter (where f.status in ('submitted', 'under_review')),
    count(*) filter (where f.status in ('investigating', 'in_progress', 'in_development')),
    count(*) filter (where f.status in ('resolved', 'shipped') and f.updated_at >= now() - interval '30 days'),
    (select count(*) from public.apx_beta_testers b where b.active),
    (select r.version from public.apx_releases r where r.status = 'published' order by r.released_at desc nulls last, r.created_at desc limit 1)
  from public.apx_user_feedback f;
end;
$function$;
revoke all on function public.admin_apx_developer_metrics() from public, anon;
grant execute on function public.admin_apx_developer_metrics() to authenticated;

create or replace function public.admin_list_apx_releases()
returns table (id uuid, version text, status text, released_at timestamptz, published_at timestamptz, created_at timestamptz, updated_at timestamptz, items jsonb)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  return query select r.id, r.version, r.status, r.released_at, r.published_at, r.created_at, r.updated_at,
    coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'item_type', i.item_type, 'title', i.title, 'summary', i.summary, 'how_to_use', i.how_to_use, 'details', i.details, 'position', i.position) order by i.position, i.created_at) from public.apx_release_items i where i.release_id = r.id), '[]'::jsonb)
  from public.apx_releases r order by coalesce(r.released_at, r.created_at) desc;
end;
$function$;
revoke all on function public.admin_list_apx_releases() from public, anon;
grant execute on function public.admin_list_apx_releases() to authenticated;

create or replace function public.save_apx_release(p_id uuid, p_version text, p_released_at timestamptz, p_items jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare saved_id uuid; prior_status text;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  if p_version is null or char_length(pg_catalog.btrim(p_version)) not between 1 and 32 then raise exception 'Enter a valid release version.'; end if;
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' or pg_catalog.pg_column_size(p_items) > 65536 then raise exception 'Release notes are invalid or too large.'; end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(p_items) i where
    i->>'item_type' not in ('feature','improvement','bug_fix','known_issue')
    or char_length(coalesce(i->>'title','')) not between 1 and 120
    or char_length(coalesce(i->>'summary','')) > 500
    or pg_catalog.jsonb_typeof(coalesce(i->'how_to_use','[]'::jsonb)) <> 'array'
    or pg_catalog.jsonb_typeof(coalesce(i->'details','[]'::jsonb)) <> 'array') then
    raise exception 'One or more release note items are invalid.';
  end if;

  if p_id is null then
    insert into public.apx_releases(version, status, released_at, created_by, updated_by)
    values (pg_catalog.btrim(p_version), 'draft', p_released_at, auth.uid(), auth.uid()) returning id into saved_id;
    prior_status := null;
  else
    select status into prior_status from public.apx_releases where id = p_id for update;
    if not found then raise exception 'Release not found.'; end if;
    if prior_status = 'published' then raise exception 'Published releases cannot be edited.'; end if;
    update public.apx_releases set version = pg_catalog.btrim(p_version), released_at = p_released_at, updated_by = auth.uid(), updated_at = pg_catalog.now()
      where id = p_id returning id into saved_id;
  end if;
  delete from public.apx_release_items where release_id = saved_id;
  insert into public.apx_release_items(release_id, item_type, title, summary, how_to_use, details, position)
    select saved_id, i->>'item_type', pg_catalog.btrim(i->>'title'), coalesce(i->>'summary',''),
      array(select jsonb_array_elements_text(coalesce(i->'how_to_use','[]'::jsonb))),
      array(select jsonb_array_elements_text(coalesce(i->'details','[]'::jsonb))), ordinality::integer
    from pg_catalog.jsonb_array_elements(p_items) with ordinality as x(i, ordinality);
  insert into public.apx_developer_activity(actor_id, event_type, subject, details)
    values(auth.uid(), case when p_id is null then 'release_draft_created' else 'release_draft_updated' end, p_version, jsonb_build_object('release_id', saved_id));
  return saved_id;
end;
$function$;
revoke all on function public.save_apx_release(uuid,text,timestamptz,jsonb) from public, anon;
grant execute on function public.save_apx_release(uuid,text,timestamptz,jsonb) to authenticated;

create or replace function public.publish_apx_release(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare release_version text;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  if not exists (select 1 from public.apx_release_items i where i.release_id = p_id) then raise exception 'Add at least one release note before publishing.'; end if;
  update public.apx_releases set status = 'published', published_at = pg_catalog.now(), released_at = coalesce(released_at, pg_catalog.now()), updated_by = auth.uid(), updated_at = pg_catalog.now()
    where id = p_id and status = 'draft' returning version into release_version;
  if release_version is null then raise exception 'Draft release not found or already published.'; end if;
  insert into public.apx_developer_activity(actor_id, event_type, subject, details)
    values(auth.uid(), 'release_published', release_version, jsonb_build_object('release_id', p_id));
end;
$function$;
revoke all on function public.publish_apx_release(uuid) from public, anon;
grant execute on function public.publish_apx_release(uuid) to authenticated;

create or replace function public.admin_list_apx_beta_testers(p_search text default null, p_active boolean default null)
returns table (user_id uuid, username text, display_name text, joined_at timestamptz, active boolean, account_status text)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  return query select b.user_id, p.username, p.display_name, u.created_at, b.active,
    case when u.banned_until is not null and u.banned_until > pg_catalog.now() then 'Restricted' else 'Active' end
  from public.apx_beta_testers b join auth.users u on u.id = b.user_id join public.profiles p on p.id = b.user_id
  where (p_active is null or b.active = p_active)
    and (p_search is null or p.username ilike '%' || p_search || '%' or p.display_name ilike '%' || p_search || '%')
  order by b.created_at desc limit 500;
end;
$function$;
revoke all on function public.admin_list_apx_beta_testers(text,boolean) from public, anon;
grant execute on function public.admin_list_apx_beta_testers(text,boolean) to authenticated;

create or replace function public.admin_search_apx_profiles(p_search text)
returns table (user_id uuid, username text, display_name text)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  if p_search is null or char_length(pg_catalog.btrim(p_search)) < 2 then return; end if;
  return query select p.id, p.username, p.display_name from public.profiles p
    where p.username ilike '%' || pg_catalog.btrim(p_search) || '%'
       or p.display_name ilike '%' || pg_catalog.btrim(p_search) || '%'
    order by p.username limit 50;
end;
$function$;
revoke all on function public.admin_search_apx_profiles(text) from public, anon;
grant execute on function public.admin_search_apx_profiles(text) to authenticated;

create or replace function public.set_apx_beta_tester(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = ''
as $function$
declare target_name text;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  if p_active then
    insert into public.apx_beta_testers(user_id, added_by, active) values(p_user_id, auth.uid(), true)
      on conflict(user_id) do update set active = true;
    select coalesce(display_name, username) into target_name from public.profiles where id = p_user_id;
    if target_name is null then raise exception 'Player not found.'; end if;
  else
    delete from public.apx_beta_testers where user_id = p_user_id;
    select coalesce(display_name, username) into target_name from public.profiles where id = p_user_id;
  end if;
  insert into public.apx_developer_activity(actor_id, event_type, subject, details)
    values(auth.uid(), case when p_active then 'beta_tester_added' else 'beta_tester_removed' end, coalesce(target_name, 'APX player'), jsonb_build_object('user_id', p_user_id));
end;
$function$;
revoke all on function public.set_apx_beta_tester(uuid,boolean) from public, anon;
grant execute on function public.set_apx_beta_tester(uuid,boolean) to authenticated;

create or replace function public.admin_list_apx_developer_activity()
returns table (id text, actor_username text, event_type text, subject text, details jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  return query
    select activity.id, activity.actor_username, activity.event_type, activity.subject, activity.details, activity.created_at
    from (
      select 'workspace:' || a.id::text as id, p.username as actor_username, a.event_type, a.subject, a.details, a.created_at
      from public.apx_developer_activity a left join public.profiles p on p.id = a.actor_id
      union all
      select 'feedback:' || a.id::text, p.username, a.action,
        f.ticket_id || ' · ' || f.title,
        a.changes,
        a.created_at
      from public.apx_feedback_audit a
      join public.apx_user_feedback f on f.id = a.feedback_id
      left join public.profiles p on p.id = a.actor_id
    ) activity order by activity.created_at desc limit 100;
end;
$function$;
revoke all on function public.admin_list_apx_developer_activity() from public, anon;
grant execute on function public.admin_list_apx_developer_activity() to authenticated;

-- Notify staff through the existing notification table; unique event keys make
-- retries and Realtime reconnects idempotent.
alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (kind in (
  'friend_request_received','friend_request_accepted','message','community','feedback_received','feedback_status_changed',
  'feedback_reply','suggestion_status_changed','suggestion_shipped','release_published',
  'developer_bug_report','developer_critical_bug','developer_suggestion','developer_feedback_reply'
));

create or replace function public.notify_apx_developer_feedback()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare notification_kind text;
begin
  if tg_op = 'INSERT' then
    notification_kind := case when new.kind = 'idea' then 'developer_suggestion'
      when new.severity = 'Critical' then 'developer_critical_bug' else 'developer_bug_report' end;
  elsif new.status is distinct from old.status then
    return new;
  else
    return new;
  end if;
  insert into public.apx_notifications(recipient_id, actor_id, kind, event_id)
    select u.id, new.reporter_id, notification_kind, new.id from auth.users u
    where u.id <> new.reporter_id and u.raw_app_meta_data ->> 'apx_role' in ('admin','developer')
    on conflict (recipient_id, kind, event_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.notify_apx_developer_feedback() from public, anon, authenticated;
create trigger apx_feedback_developer_notifications after insert on public.apx_user_feedback
  for each row execute function public.notify_apx_developer_feedback();

create or replace function public.notify_apx_developer_reply()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare report_owner uuid;
begin
  if new.visibility <> 'user' then return new; end if;
  select reporter_id into report_owner from public.apx_user_feedback where id = new.feedback_id;
  insert into public.apx_notifications(recipient_id, actor_id, kind, event_id)
    select u.id, new.author_id, 'developer_feedback_reply', new.id from auth.users u
    where u.id <> new.author_id and u.id <> report_owner and u.raw_app_meta_data ->> 'apx_role' in ('admin','developer')
    on conflict (recipient_id, kind, event_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.notify_apx_developer_reply() from public, anon, authenticated;
create trigger apx_feedback_developer_reply_notifications after insert on public.apx_feedback_comments
  for each row execute function public.notify_apx_developer_reply();

-- Record reply events without copying comment bodies into the activity feed.
create or replace function public.notify_apx_feedback_comment()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare target_user uuid;
begin
  if new.visibility = 'internal' then
    insert into public.apx_feedback_audit (feedback_id, actor_id, action)
    values (new.feedback_id, new.author_id, 'internal_note_added');
    return new;
  end if;
  select reporter_id into target_user from public.apx_user_feedback where id = new.feedback_id;
  if target_user is not null then
    insert into public.apx_feedback_audit (feedback_id, actor_id, action, changes)
    values (new.feedback_id, new.author_id,
      case when new.author_id = target_user then 'player_follow_up' else 'developer_response_sent' end,
      jsonb_build_object('visibility', new.visibility));
  end if;
  if target_user is not null and target_user <> new.author_id then
    insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
    values (target_user, new.author_id, 'feedback_reply', new.id)
    on conflict (recipient_id, kind, event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.notify_apx_feedback_comment() from public, anon, authenticated;

commit;
