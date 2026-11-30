begin;

-- Trusted administrative authorization comes from Supabase app_metadata, which
-- authenticated users cannot edit themselves. Set apx_role=admin or developer
-- through a trusted Supabase Auth Admin operation.
create or replace function public.is_apx_feedback_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'apx_role') in ('admin', 'developer'),
    false
  );
$function$;
revoke all on function public.is_apx_feedback_admin() from public, anon;
grant execute on function public.is_apx_feedback_admin() to authenticated;

create or replace function public.apx_feedback_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;
revoke all on function public.apx_feedback_touch_updated_at() from public, anon, authenticated;

create sequence if not exists public.apx_feedback_ticket_seq start with 10000;
revoke all on sequence public.apx_feedback_ticket_seq from public, anon, authenticated;

alter table public.apx_user_feedback
  add column if not exists ticket_id text,
  add column if not exists category text not null default 'Other',
  add column if not exists severity text,
  add column if not exists expected_behavior text,
  add column if not exists actual_behavior text,
  add column if not exists diagnostics jsonb not null default '{}'::jsonb,
  add column if not exists assigned_to uuid references auth.users (id) on delete set null,
  add column if not exists release_version text,
  add column if not exists resolution_explanation text,
  add column if not exists merged_into uuid references public.apx_user_feedback (id) on delete set null,
  add column if not exists updated_at timestamptz not null default pg_catalog.now();

update public.apx_user_feedback
set ticket_id = 'APX-' || pg_catalog.lpad(nextval('public.apx_feedback_ticket_seq')::text, 5, '0')
where ticket_id is null;
alter table public.apx_user_feedback alter column ticket_id set default ('APX-' || pg_catalog.lpad(nextval('public.apx_feedback_ticket_seq')::text, 5, '0'));
alter table public.apx_user_feedback alter column ticket_id set not null;
alter table public.apx_user_feedback alter column category set default 'Other';
alter table public.apx_user_feedback alter column category set not null;

alter table public.apx_user_feedback drop constraint if exists apx_user_feedback_status_valid;
alter table public.apx_user_feedback drop constraint if exists apx_user_feedback_category_valid;
alter table public.apx_user_feedback drop constraint if exists apx_user_feedback_severity_valid;
alter table public.apx_user_feedback drop constraint if exists apx_user_feedback_kind_status_valid;
alter table public.apx_user_feedback add constraint apx_user_feedback_ticket_unique unique (ticket_id);
alter table public.apx_user_feedback add constraint apx_user_feedback_category_valid check (category in (
  'Authentication', 'Profiles', 'Friends', 'Direct Messages', 'Group Chats', 'Voice',
  'Communities', 'Teams', 'Notifications', 'APX Desktop', 'Game Integrations', 'Other'
));
alter table public.apx_user_feedback add constraint apx_user_feedback_severity_valid
  check (severity is null or severity in ('Low', 'Normal', 'High', 'Critical'));
update public.apx_user_feedback set status = 'submitted' where status = 'open';
alter table public.apx_user_feedback add constraint apx_user_feedback_kind_status_valid check (
  (kind = 'bug' and status in ('submitted', 'under_review', 'investigating', 'in_progress', 'need_more_information', 'resolved', 'duplicate', 'wont_fix'))
  or (kind = 'idea' and status in ('submitted', 'under_review', 'considering', 'planned', 'in_development', 'shipped', 'declined'))
);
alter table public.apx_user_feedback add constraint apx_user_feedback_bug_severity check (
  (kind = 'bug' and severity is not null) or (kind = 'idea' and severity is null)
);
alter table public.apx_user_feedback drop constraint if exists apx_user_feedback_expected_length;
alter table public.apx_user_feedback add constraint apx_user_feedback_expected_length
  check ((expected_behavior is null or char_length(expected_behavior) <= 1000)
    and (actual_behavior is null or char_length(actual_behavior) <= 1000));
alter table public.apx_user_feedback drop constraint if exists apx_user_feedback_page_version_length;
alter table public.apx_user_feedback add constraint apx_user_feedback_page_version_length
  check (char_length(page_path) between 1 and 200 and char_length(app_version) between 1 and 32);
create index if not exists apx_user_feedback_public_ideas
  on public.apx_user_feedback (created_at desc) where kind = 'idea' and merged_into is null;
create index if not exists apx_user_feedback_assigned_queue
  on public.apx_user_feedback (assigned_to, status, created_at desc);
create trigger apx_user_feedback_touch_updated_at
  before update on public.apx_user_feedback
  for each row execute function public.apx_feedback_touch_updated_at();

-- Add trusted admin reads while retaining owner-only access to private reports
-- and public read access only to feature suggestions.
create policy "Feedback reporters admins and public suggestions can read"
  on public.apx_user_feedback for select to authenticated
  using (
    public.is_apx_feedback_admin()
    or reporter_id = (select auth.uid())
    or (kind = 'idea' and merged_into is null)
  );
grant select (id, ticket_id, kind, title, description, reproduction_steps,
  page_path, app_version, status, created_at, updated_at, category, severity,
  expected_behavior, actual_behavior, release_version,
  resolution_explanation, merged_into)
  on public.apx_user_feedback to authenticated;
revoke insert on public.apx_user_feedback from authenticated;
revoke insert (reporter_id, kind, title, description, reproduction_steps, page_path, app_version)
  on public.apx_user_feedback from authenticated;
grant update (status, category, severity, assigned_to, release_version,
  resolution_explanation, merged_into)
  on public.apx_user_feedback to authenticated;
create policy "Only feedback admins can manage reports"
  on public.apx_user_feedback for update to authenticated
  using (public.is_apx_feedback_admin())
  with check (public.is_apx_feedback_admin());

-- Serialize per-account submissions before enforcing a modest abuse limit.
create or replace function public.limit_apx_feedback_submissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare recent_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.reporter_id::text, 0));
  select pg_catalog.count(*) into recent_count
  from public.apx_user_feedback f
  where f.reporter_id = new.reporter_id
    and f.created_at > pg_catalog.now() - interval '15 minutes';
  if recent_count >= 5 then
    raise exception using errcode = 'P0001', message = 'Feedback submission limit reached. Try again later.';
  end if;
  return new;
end;
$function$;
revoke all on function public.limit_apx_feedback_submissions() from public, anon, authenticated;
create trigger apx_user_feedback_rate_limit
  before insert on public.apx_user_feedback
  for each row execute function public.limit_apx_feedback_submissions();

-- Persistent status history and a split public/internal conversation thread.
create table public.apx_feedback_status_history (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  feedback_id uuid not null references public.apx_user_feedback (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  old_status text,
  new_status text not null,
  public_explanation text,
  created_at timestamptz not null default pg_catalog.now()
);
create index apx_feedback_status_history_report on public.apx_feedback_status_history (feedback_id, created_at);

create table public.apx_feedback_comments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  feedback_id uuid not null references public.apx_user_feedback (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  visibility text not null,
  body text not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint apx_feedback_comment_visibility check (visibility in ('user', 'public', 'internal')),
  constraint apx_feedback_comment_body_length check (char_length(body) between 1 and 4000)
);
create index apx_feedback_comments_report on public.apx_feedback_comments (feedback_id, created_at);

create table public.apx_feedback_audit (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  feedback_id uuid not null references public.apx_user_feedback (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  changes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);

alter table public.apx_feedback_status_history enable row level security;
alter table public.apx_feedback_comments enable row level security;
alter table public.apx_feedback_audit enable row level security;
revoke all on public.apx_feedback_status_history, public.apx_feedback_comments, public.apx_feedback_audit from public, anon, authenticated;
grant select on public.apx_feedback_status_history, public.apx_feedback_comments to authenticated;
grant insert (feedback_id, author_id, visibility, body) on public.apx_feedback_comments to authenticated;
create policy "Reporters and admins can read status history"
  on public.apx_feedback_status_history for select to authenticated
  using (
    public.is_apx_feedback_admin()
    or exists (select 1 from public.apx_user_feedback f where f.id = feedback_id and f.reporter_id = (select auth.uid()))
  );
create policy "Reporters see public feedback replies and admins see all"
  on public.apx_feedback_comments for select to authenticated
  using (
    public.is_apx_feedback_admin()
    or (visibility = 'public' and exists (
      select 1 from public.apx_user_feedback f where f.id = feedback_id and f.kind = 'idea' and f.merged_into is null
    ))
    or (visibility <> 'internal' and exists (
      select 1 from public.apx_user_feedback f where f.id = feedback_id and f.reporter_id = (select auth.uid())
    ))
  );
create policy "Reporters add follow-up and admins reply"
  on public.apx_feedback_comments for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and (
      (visibility = 'user' and exists (
        select 1 from public.apx_user_feedback f where f.id = feedback_id and f.reporter_id = (select auth.uid())
      ))
      or (visibility in ('public', 'internal') and public.is_apx_feedback_admin())
    )
  );
create policy "Feedback audit is admin only"
  on public.apx_feedback_audit for select to authenticated
  using (public.is_apx_feedback_admin());

create or replace function public.record_apx_feedback_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare history_id uuid;
begin
  if tg_op = 'INSERT' then
    insert into public.apx_feedback_status_history (feedback_id, actor_id, old_status, new_status)
    values (new.id, new.reporter_id, null, new.status)
    returning id into history_id;
    insert into public.apx_feedback_audit (feedback_id, actor_id, action, changes)
    values (new.id, new.reporter_id, 'submitted', pg_catalog.jsonb_build_object('kind', new.kind, 'category', new.category));
    insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
    values (new.reporter_id, null, 'feedback_received', new.id)
    on conflict (recipient_id, kind, event_id) do nothing;
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.apx_feedback_status_history (feedback_id, actor_id, old_status, new_status, public_explanation)
    values (new.id, auth.uid(), old.status, new.status, new.resolution_explanation)
    returning id into history_id;
    insert into public.apx_feedback_audit (feedback_id, actor_id, action, changes)
    values (new.id, auth.uid(), 'status_changed', pg_catalog.jsonb_build_object('from', old.status, 'to', new.status, 'release_version', new.release_version));
    insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
    values (
      new.reporter_id,
      auth.uid(),
      case when new.kind = 'idea' and new.status = 'shipped' then 'suggestion_shipped'
        when new.kind = 'idea' then 'suggestion_status_changed' else 'feedback_status_changed' end,
      history_id
    ) on conflict (recipient_id, kind, event_id) do nothing;
  elsif new.assigned_to is distinct from old.assigned_to
    or new.category is distinct from old.category
    or new.severity is distinct from old.severity
    or new.release_version is distinct from old.release_version
    or new.merged_into is distinct from old.merged_into then
    insert into public.apx_feedback_audit (feedback_id, actor_id, action, changes)
    values (new.id, auth.uid(), 'report_updated', pg_catalog.jsonb_build_object(
      'assignment_changed', new.assigned_to is distinct from old.assigned_to,
      'category_changed', new.category is distinct from old.category,
      'severity_changed', new.severity is distinct from old.severity,
      'release_changed', new.release_version is distinct from old.release_version,
      'merge_changed', new.merged_into is distinct from old.merged_into
    ));
  end if;
  return new;
end;
$function$;
revoke all on function public.record_apx_feedback_change() from public, anon, authenticated;
create trigger apx_user_feedback_record_changes
  after insert or update on public.apx_user_feedback
  for each row execute function public.record_apx_feedback_change();

create or replace function public.notify_apx_feedback_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare target_user uuid;
begin
  if new.visibility = 'internal' then
    insert into public.apx_feedback_audit (feedback_id, actor_id, action)
    values (new.feedback_id, new.author_id, 'internal_note_added');
    return new;
  end if;
  select reporter_id into target_user from public.apx_user_feedback where id = new.feedback_id;
  if target_user is not null and target_user <> new.author_id then
    insert into public.apx_notifications (recipient_id, actor_id, kind, event_id)
    values (target_user, new.author_id, 'feedback_reply', new.id)
    on conflict (recipient_id, kind, event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.notify_apx_feedback_comment() from public, anon, authenticated;
create trigger apx_feedback_comments_notify
  after insert on public.apx_feedback_comments
  for each row execute function public.notify_apx_feedback_comment();

-- Suggestion votes: one row per account and suggestion; update changes the
-- direction, delete removes the vote. Suggestions themselves remain public.
create table public.apx_feedback_votes (
  feedback_id uuid not null references public.apx_user_feedback (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  vote smallint not null check (vote in (-1, 1)),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (feedback_id, user_id)
);
alter table public.apx_feedback_votes enable row level security;
revoke all on public.apx_feedback_votes from public, anon, authenticated;
create policy "Signed-in users can view votes for public suggestions"
  on public.apx_feedback_votes for select to authenticated
  using (exists (
    select 1 from public.apx_user_feedback f where f.id = feedback_id and f.kind = 'idea' and f.merged_into is null
  ));
create policy "Users vote only once per public suggestion"
  on public.apx_feedback_votes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.apx_user_feedback f where f.id = feedback_id and f.kind = 'idea' and f.merged_into is null)
  );
create policy "Users can change or remove only their own suggestion vote"
  on public.apx_feedback_votes for update to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from public.apx_user_feedback f where f.id = feedback_id and f.kind = 'idea' and f.merged_into is null
  ))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.apx_user_feedback f where f.id = feedback_id and f.kind = 'idea' and f.merged_into is null
  ));
create policy "Users can remove only their own suggestion vote"
  on public.apx_feedback_votes for delete to authenticated
  using (user_id = (select auth.uid()));

-- Track vote actions separately from the current vote state so changing a
-- vote cannot bypass the submission rate limit by repeatedly updating one row.
create table public.apx_feedback_vote_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now()
);
create index apx_feedback_vote_events_user_time
  on public.apx_feedback_vote_events (user_id, created_at desc);
alter table public.apx_feedback_vote_events enable row level security;
revoke all on public.apx_feedback_vote_events from public, anon, authenticated;

-- Private uploads are bound to both the authenticated owner folder and a
-- feedback row owned by that account. Objects are served only with short-lived
-- signed URLs after this RLS check.
create table public.apx_feedback_attachments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  feedback_id uuid not null references public.apx_user_feedback (id) on delete cascade,
  uploader_id uuid not null references auth.users (id) on delete cascade,
  object_path text not null unique,
  original_name text not null,
  mime_type text not null,
  size_bytes bigint not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint apx_feedback_attachment_mime check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm')),
  constraint apx_feedback_attachment_size check (size_bytes between 1 and 26214400),
  constraint apx_feedback_attachment_filename_length check (char_length(original_name) between 1 and 255)
);
create index apx_feedback_attachments_report on public.apx_feedback_attachments (feedback_id, created_at);
alter table public.apx_feedback_attachments enable row level security;
revoke all on public.apx_feedback_attachments from public, anon, authenticated;
grant select on public.apx_feedback_attachments to authenticated;
grant insert (feedback_id, uploader_id, object_path, original_name, mime_type, size_bytes)
  on public.apx_feedback_attachments to authenticated;
create policy "Report owners and admins can view attachment metadata"
  on public.apx_feedback_attachments for select to authenticated
  using (
    public.is_apx_feedback_admin()
    or uploader_id = (select auth.uid())
  );
create policy "Report owners attach files to their own submission"
  on public.apx_feedback_attachments for insert to authenticated
  with check (
    uploader_id = (select auth.uid())
    and exists (select 1 from public.apx_user_feedback f where f.id = feedback_id and f.reporter_id = (select auth.uid()))
    and object_path like (select auth.uid())::text || '/' || feedback_id::text || '/%'
  );

-- Fail rather than silently changing a bucket that already contains unrelated
-- configuration or files.
do $block$
declare existing_bucket storage.buckets%rowtype;
begin
  select * into existing_bucket from storage.buckets where id = 'apx-feedback-attachments';
  if found then
    if existing_bucket.public
      or existing_bucket.file_size_limit is distinct from 26214400
      or existing_bucket.allowed_mime_types is distinct from array['image/png','image/jpeg','image/webp','video/mp4','video/webm']::text[] then
      raise exception 'Bucket apx-feedback-attachments already exists with a different configuration; inspect it before continuing.';
    end if;
  else
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('apx-feedback-attachments', 'apx-feedback-attachments', false, 26214400,
      array['image/png','image/jpeg','image/webp','video/mp4','video/webm']);
  end if;
end;
$block$;

create policy "Feedback owners and admins can view private feedback uploads"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'apx-feedback-attachments'
    and (public.is_apx_feedback_admin() or exists (
      select 1 from public.apx_user_feedback f
      where f.id::text = (storage.foldername(name))[2]
        and f.reporter_id = (select auth.uid())
    ))
  );
create policy "Feedback owners upload only into their own report folders"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'apx-feedback-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.apx_user_feedback f
      where f.id::text = (storage.foldername(name))[2]
        and f.reporter_id = (select auth.uid())
    )
  );
create policy "Feedback owners or admins delete private feedback uploads"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'apx-feedback-attachments'
    and (public.is_apx_feedback_admin() or (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and exists (
        select 1 from public.apx_user_feedback f
        where f.id::text = (storage.foldername(name))[2]
          and f.reporter_id = (select auth.uid())
      )
    ))
  );

-- A SECURITY DEFINER insert function centralizes validation, safe diagnostics,
-- ticket generation, and the RLS-checked reporter identity.
create or replace function public.submit_apx_feedback(
  p_kind text,
  p_title text,
  p_category text,
  p_severity text,
  p_description text,
  p_reproduction_steps text default null,
  p_expected_behavior text default null,
  p_actual_behavior text default null,
  p_page_path text default '/',
  p_app_version text default 'v0.2',
  p_diagnostics jsonb default '{}'::jsonb
)
returns table (id uuid, ticket_id text)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'Sign-in is required.'; end if;
  if p_kind not in ('bug', 'idea') then raise exception 'Invalid feedback category.'; end if;
  if pg_catalog.char_length(pg_catalog.btrim(p_title)) not between 5 and 120 then raise exception 'Title must be 5 to 120 characters.'; end if;
  if pg_catalog.char_length(pg_catalog.btrim(p_description)) not between 10 and 4000 then raise exception 'Description must be 10 to 4000 characters.'; end if;
  if p_page_path is null or pg_catalog.char_length(p_page_path) > 200 or p_page_path !~ '^/[A-Za-z0-9_./?=&%-]*$' then raise exception 'Invalid page path.'; end if;
  if p_app_version is null or pg_catalog.char_length(p_app_version) > 32 then raise exception 'Invalid app version.'; end if;
  if p_kind = 'bug' and p_severity not in ('Low', 'Normal', 'High', 'Critical') then raise exception 'Choose a valid issue severity.'; end if;
  if p_kind = 'idea' and p_severity is not null then raise exception 'Suggestions do not have an issue severity.'; end if;
  if p_diagnostics is null or pg_catalog.jsonb_typeof(p_diagnostics) <> 'object'
     or pg_catalog.pg_column_size(p_diagnostics) > 4096 then raise exception 'Invalid diagnostic details.'; end if;
  if exists (
    select 1 from pg_catalog.jsonb_object_keys(p_diagnostics) as diagnostic_keys(key)
    where key not in ('browser', 'operating_system')
  ) then raise exception 'Diagnostic details contain unsupported fields.'; end if;
  if p_diagnostics ->> 'browser' is null
    or p_diagnostics ->> 'browser' not in ('Chrome', 'Edge', 'Firefox', 'Safari', 'Other')
    or p_diagnostics ->> 'operating_system' is null
    or p_diagnostics ->> 'operating_system' not in ('Windows', 'macOS', 'Android', 'iOS', 'Linux', 'Other') then
    raise exception 'Diagnostic details are invalid.';
  end if;
  if p_category not in ('Authentication', 'Profiles', 'Friends', 'Direct Messages', 'Group Chats', 'Voice',
    'Communities', 'Teams', 'Notifications', 'APX Desktop', 'Game Integrations', 'Other') then
    raise exception 'Choose a valid APX category.';
  end if;

  return query insert into public.apx_user_feedback (
    reporter_id, kind, title, category, severity, description, reproduction_steps,
    expected_behavior, actual_behavior, page_path, app_version, diagnostics
  ) values (
    auth.uid(), p_kind, pg_catalog.btrim(p_title), p_category, p_severity,
    pg_catalog.btrim(p_description), nullif(pg_catalog.btrim(p_reproduction_steps), ''),
    nullif(pg_catalog.btrim(p_expected_behavior), ''), nullif(pg_catalog.btrim(p_actual_behavior), ''),
    p_page_path, p_app_version, pg_catalog.jsonb_build_object(
      'browser', p_diagnostics ->> 'browser',
      'operating_system', p_diagnostics ->> 'operating_system',
      'submitted_at', pg_catalog.now(),
      'page', p_page_path
    )
  ) returning apx_user_feedback.id, apx_user_feedback.ticket_id;
end;
$function$;
revoke all on function public.submit_apx_feedback(text,text,text,text,text,text,text,text,text,text,jsonb) from public, anon;
grant execute on function public.submit_apx_feedback(text,text,text,text,text,text,text,text,text,text,jsonb) to authenticated;

create or replace function public.is_apx_feedback_admin_session()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$ select public.is_apx_feedback_admin(); $function$;
revoke all on function public.is_apx_feedback_admin_session() from public, anon;
grant execute on function public.is_apx_feedback_admin_session() to authenticated;

create or replace function public.merge_apx_feedback_suggestions(p_source uuid, p_target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Administrator access required.'; end if;
  if p_source = p_target then raise exception 'A suggestion cannot be merged into itself.'; end if;
  if not exists (select 1 from public.apx_user_feedback where id = p_source and kind = 'idea')
     or not exists (select 1 from public.apx_user_feedback where id = p_target and kind = 'idea' and merged_into is null) then
    raise exception 'Choose two valid suggestions.';
  end if;
  insert into public.apx_feedback_votes (feedback_id, user_id, vote)
  select p_target, user_id, vote from public.apx_feedback_votes where feedback_id = p_source
  on conflict (feedback_id, user_id) do update set vote = excluded.vote, updated_at = pg_catalog.now();
  delete from public.apx_feedback_votes where feedback_id = p_source;
  update public.apx_user_feedback set merged_into = p_target, status = 'declined' where id = p_source;
end;
$function$;
revoke all on function public.merge_apx_feedback_suggestions(uuid,uuid) from public, anon;
grant execute on function public.merge_apx_feedback_suggestions(uuid,uuid) to authenticated;

create or replace function public.cast_apx_feedback_vote(p_feedback_id uuid, p_vote smallint)
returns smallint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_vote smallint;
  recent_vote_count integer;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'Sign-in is required.'; end if;
  if p_vote is not null and p_vote not in (-1, 1) then raise exception 'Invalid vote.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text || p_feedback_id::text, 1));
  if not exists (select 1 from public.apx_user_feedback f where f.id = p_feedback_id and f.kind = 'idea' and f.merged_into is null) then
    raise exception 'That suggestion is no longer available.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 2));
  select pg_catalog.count(*) into recent_vote_count
  from public.apx_feedback_vote_events e
  where e.user_id = auth.uid()
    and e.created_at > pg_catalog.now() - interval '10 minutes';
  if recent_vote_count >= 60 then
    raise exception using errcode = 'P0001', message = 'Vote limit reached. Try again later.';
  end if;
  insert into public.apx_feedback_vote_events (user_id) values (auth.uid());
  select vote into current_vote from public.apx_feedback_votes
    where feedback_id = p_feedback_id and user_id = auth.uid() for update;
  if p_vote is null or current_vote = p_vote then
    delete from public.apx_feedback_votes where feedback_id = p_feedback_id and user_id = auth.uid();
    return null;
  elsif current_vote is null then
    insert into public.apx_feedback_votes (feedback_id, user_id, vote) values (p_feedback_id, auth.uid(), p_vote);
  else
    update public.apx_feedback_votes set vote = p_vote where feedback_id = p_feedback_id and user_id = auth.uid();
  end if;
  return p_vote;
end;
$function$;
revoke all on function public.cast_apx_feedback_vote(uuid,smallint) from public, anon;
grant execute on function public.cast_apx_feedback_vote(uuid,smallint) to authenticated;

create or replace function public.get_apx_feedback_vote_totals(p_feedback_ids uuid[])
returns table (feedback_id uuid, upvotes bigint, downvotes bigint, my_vote smallint)
language sql
stable
security definer
set search_path = ''
as $function$
  select f.id,
    pg_catalog.count(v.user_id) filter (where v.vote = 1),
    pg_catalog.count(v.user_id) filter (where v.vote = -1),
    pg_catalog.max(v.vote) filter (where v.user_id = auth.uid())
  from public.apx_user_feedback f
  left join public.apx_feedback_votes v on v.feedback_id = f.id
  where f.kind = 'idea' and f.merged_into is null
    and f.id = any(coalesce(p_feedback_ids, array[]::uuid[]))
    and pg_catalog.cardinality(p_feedback_ids) <= 200
  group by f.id
$function$;
revoke all on function public.get_apx_feedback_vote_totals(uuid[]) from public, anon;
grant execute on function public.get_apx_feedback_vote_totals(uuid[]) to authenticated;

create or replace function public.get_my_apx_feedback()
returns table (
  id uuid, ticket_id text, kind text, title text, category text, severity text,
  description text, reproduction_steps text, expected_behavior text, actual_behavior text,
  status text, created_at timestamptz, updated_at timestamptz, release_version text,
  resolution_explanation text, merged_into uuid
)
language sql
stable
security definer
set search_path = ''
as $function$
  select f.id, f.ticket_id, f.kind, f.title, f.category, f.severity,
    f.description, f.reproduction_steps, f.expected_behavior, f.actual_behavior,
    f.status, f.created_at, f.updated_at, f.release_version,
    f.resolution_explanation, f.merged_into
  from public.apx_user_feedback f
  where f.reporter_id = auth.uid()
  order by f.created_at desc
$function$;
revoke all on function public.get_my_apx_feedback() from public, anon;
grant execute on function public.get_my_apx_feedback() to authenticated;

create or replace function public.admin_list_apx_feedback(
  p_kind text default null,
  p_status text default null,
  p_category text default null,
  p_severity text default null,
  p_search text default null,
  p_sort text default 'newest'
)
returns table (
  id uuid, ticket_id text, reporter_id uuid, reporter_username text, reporter_display_name text,
  kind text, title text, category text, severity text, description text,
  reproduction_steps text, expected_behavior text, actual_behavior text,
  page_path text, app_version text, diagnostics jsonb, status text,
  assigned_to uuid, release_version text, resolution_explanation text,
  merged_into uuid, created_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Administrator access required.'; end if;
  return query
    select f.id, f.ticket_id, f.reporter_id, p.username, p.display_name,
      f.kind, f.title, f.category, f.severity, f.description,
      f.reproduction_steps, f.expected_behavior, f.actual_behavior,
      f.page_path, f.app_version, f.diagnostics, f.status,
      f.assigned_to, f.release_version, f.resolution_explanation,
      f.merged_into, f.created_at, f.updated_at
    from public.apx_user_feedback f
    left join public.profiles p on p.id = f.reporter_id
    where (p_kind is null or f.kind = p_kind)
      and (p_status is null or f.status = p_status)
      and (p_category is null or f.category = p_category)
      and (p_severity is null or f.severity = p_severity)
      and (p_search is null or f.ticket_id ilike '%' || p_search || '%'
        or f.title ilike '%' || p_search || '%' or f.description ilike '%' || p_search || '%')
    order by
      case when p_sort = 'oldest' then f.created_at end asc,
      case when p_sort <> 'oldest' then f.created_at end desc
    limit 500;
end;
$function$;
revoke all on function public.admin_list_apx_feedback(text,text,text,text,text,text) from public, anon;
grant execute on function public.admin_list_apx_feedback(text,text,text,text,text,text) to authenticated;

create or replace function public.list_apx_feedback_staff()
returns table (id uuid, username text, display_name text, role text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Administrator access required.'; end if;
  return query
    select p.id, p.username, p.display_name, u.raw_app_meta_data ->> 'apx_role'
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.raw_app_meta_data ->> 'apx_role' in ('admin', 'developer')
    order by p.display_name;
end;
$function$;
revoke all on function public.list_apx_feedback_staff() from public, anon;
grant execute on function public.list_apx_feedback_staff() to authenticated;

create or replace function public.apx_feedback_admin_metrics()
returns table (
  total_bugs bigint, open_reports bigint, critical_reports bigint,
  investigating_reports bigint, in_progress_reports bigint,
  resolved_reports bigint, total_suggestions bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Administrator access required.'; end if;
  return query select
    pg_catalog.count(*) filter (where kind = 'bug'),
    pg_catalog.count(*) filter (where kind = 'bug' and status in ('submitted', 'under_review')),
    pg_catalog.count(*) filter (where kind = 'bug' and severity = 'Critical' and status not in ('resolved', 'duplicate', 'wont_fix')),
    pg_catalog.count(*) filter (where kind = 'bug' and status = 'investigating'),
    pg_catalog.count(*) filter (where kind = 'bug' and status = 'in_progress'),
    pg_catalog.count(*) filter (where kind = 'bug' and status = 'resolved'),
    pg_catalog.count(*) filter (where kind = 'idea' and merged_into is null)
  from public.apx_user_feedback;
end;
$function$;
revoke all on function public.apx_feedback_admin_metrics() from public, anon;
grant execute on function public.apx_feedback_admin_metrics() to authenticated;

-- Extend the one existing notification system instead of adding a second one.
alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (
  kind in ('friend_request_received', 'friend_request_accepted', 'message', 'community',
    'feedback_received', 'feedback_status_changed', 'feedback_reply', 'suggestion_status_changed', 'suggestion_shipped')
);

commit;
