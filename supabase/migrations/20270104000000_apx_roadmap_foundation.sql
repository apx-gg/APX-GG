begin;

-- Official roadmap records are authored only by users with the trusted
-- app_metadata role checked by the existing APX Developer Center helper.
create table public.apx_roadmap_features (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  title text not null check (char_length(pg_catalog.btrim(title)) between 3 and 100),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  short_description text not null default '' check (char_length(short_description) <= 220),
  description text not null default '' check (char_length(description) <= 5000),
  category text not null default 'General improvements' check (char_length(category) between 1 and 60),
  status text not null default 'not_started' check (status in ('not_started','in_progress','testing','community_beta','released','on_hold')),
  icon text not null default 'sparkles' check (icon in ('sparkles','users','message-square','shield','gamepad-2','chart-no-axes-combined','monitor','lightbulb','rocket','wrench','zap','trophy')),
  cover_asset text check (cover_asset is null or char_length(cover_asset) <= 300),
  priority integer not null default 100 check (priority between 0 and 100000),
  is_featured boolean not null default false,
  is_published boolean not null default false,
  voting_enabled boolean not null default false,
  release_window text check (release_window is null or char_length(release_window) <= 60),
  release_reference uuid references public.apx_releases(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  published_at timestamptz,
  released_at timestamptz,
  archived_at timestamptz,
  check ((is_published and published_at is not null) or (not is_published and published_at is null)),
  check ((status = 'released' and released_at is not null and release_reference is not null) or status <> 'released')
);

create unique index apx_roadmap_one_featured_home
  on public.apx_roadmap_features ((is_featured))
  where is_featured and is_published and archived_at is null;
create index apx_roadmap_public_order
  on public.apx_roadmap_features (priority, created_at desc)
  where is_published and archived_at is null;
create index apx_roadmap_release_reference
  on public.apx_roadmap_features (release_reference) where release_reference is not null;

create table public.apx_roadmap_tasks (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  feature_id uuid not null references public.apx_roadmap_features(id) on delete cascade,
  title text not null check (char_length(pg_catalog.btrim(title)) between 2 and 140),
  description text not null default '' check (char_length(description) <= 1200),
  status text not null default 'not_started' check (status in ('not_started','in_progress','testing','community_beta','released','on_hold')),
  display_order integer not null default 0 check (display_order between 0 and 100000),
  is_public boolean not null default true,
  public_note text check (public_note is null or char_length(public_note) <= 500),
  completed_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  check (display_order >= 0)
);
create index apx_roadmap_tasks_feature_order on public.apx_roadmap_tasks(feature_id, display_order);

create table public.apx_roadmap_updates (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  feature_id uuid not null references public.apx_roadmap_features(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  title text not null check (char_length(pg_catalog.btrim(title)) between 3 and 140),
  body text not null check (char_length(pg_catalog.btrim(body)) between 10 and 5000),
  is_published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  check ((is_published and published_at is not null) or (not is_published and published_at is null))
);
create index apx_roadmap_updates_feature_time on public.apx_roadmap_updates(feature_id, published_at desc) where is_published;

create table public.apx_roadmap_votes (
  feature_id uuid not null references public.apx_roadmap_features(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (feature_id, user_id)
);
create index apx_roadmap_votes_feature on public.apx_roadmap_votes(feature_id);

create table public.apx_roadmap_follows (
  feature_id uuid not null references public.apx_roadmap_features(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_preferences jsonb not null default '{"status":true,"updates":true,"release":true}'::jsonb
    check (pg_catalog.jsonb_typeof(notification_preferences) = 'object'
      and notification_preferences ?& array['status','updates','release']
      and notification_preferences->'status' in ('true'::jsonb,'false'::jsonb)
      and notification_preferences->'updates' in ('true'::jsonb,'false'::jsonb)
      and notification_preferences->'release' in ('true'::jsonb,'false'::jsonb)),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (feature_id, user_id)
);
create index apx_roadmap_follows_user on public.apx_roadmap_follows(user_id, created_at desc);

create table public.apx_roadmap_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  feature_id uuid references public.apx_roadmap_features(id) on delete set null,
  task_id uuid references public.apx_roadmap_tasks(id) on delete set null,
  update_id uuid references public.apx_roadmap_updates(id) on delete set null,
  action text not null,
  previous_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default pg_catalog.now()
);
create index apx_roadmap_audit_recent on public.apx_roadmap_audit_log(created_at desc);

alter table public.apx_roadmap_features enable row level security;
alter table public.apx_roadmap_tasks enable row level security;
alter table public.apx_roadmap_updates enable row level security;
alter table public.apx_roadmap_votes enable row level security;
alter table public.apx_roadmap_follows enable row level security;
alter table public.apx_roadmap_audit_log enable row level security;

revoke all on public.apx_roadmap_features, public.apx_roadmap_tasks,
  public.apx_roadmap_updates, public.apx_roadmap_votes,
  public.apx_roadmap_follows, public.apx_roadmap_audit_log
  from public, anon, authenticated;
grant select on public.apx_roadmap_features, public.apx_roadmap_tasks, public.apx_roadmap_updates to authenticated;
grant select (feature_id, user_id, notification_preferences, created_at) on public.apx_roadmap_follows to authenticated;
grant select on public.apx_roadmap_audit_log to authenticated;

create policy "Published roadmap features are visible to players"
  on public.apx_roadmap_features for select to authenticated
  using ((is_published and archived_at is null) or public.is_apx_feedback_admin());
create policy "Public tasks inherit published feature visibility"
  on public.apx_roadmap_tasks for select to authenticated
  using (
    public.is_apx_feedback_admin()
    or (is_public and exists (
      select 1 from public.apx_roadmap_features f
      where f.id = feature_id and f.is_published and f.archived_at is null
    ))
  );
create policy "Published updates inherit published feature visibility"
  on public.apx_roadmap_updates for select to authenticated
  using (
    public.is_apx_feedback_admin()
    or (is_published and exists (
      select 1 from public.apx_roadmap_features f
      where f.id = feature_id and f.is_published and f.archived_at is null
    ))
  );
create policy "Players can read their own roadmap follows"
  on public.apx_roadmap_follows for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Developers can read roadmap audit history"
  on public.apx_roadmap_audit_log for select to authenticated
  using (public.is_apx_feedback_admin());

-- Feature upserts are the only way to edit official records. Publishing is a
-- separate, explicit action and never publishes a draft as a side effect.
create or replace function public.admin_save_apx_roadmap_feature(p_feature jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  saved_id uuid;
  old_value jsonb;
  next_status text;
  next_release uuid;
  was_published boolean := false;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  if p_feature is null or pg_catalog.jsonb_typeof(p_feature) <> 'object' or pg_catalog.pg_column_size(p_feature) > 16384 then
    raise exception 'Roadmap feature data is invalid or too large.';
  end if;
  if char_length(pg_catalog.btrim(coalesce(p_feature->>'title',''))) not between 3 and 100
    or coalesce(p_feature->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or char_length(coalesce(p_feature->>'short_description','')) > 220
    or char_length(coalesce(p_feature->>'description','')) > 5000 then
    raise exception 'Enter a valid title, slug, and description.';
  end if;
  next_status := coalesce(nullif(p_feature->>'status',''), 'not_started');
  next_release := nullif(p_feature->>'release_reference','')::uuid;
  if next_status not in ('not_started','in_progress','testing','community_beta','released','on_hold') then raise exception 'Invalid roadmap status.'; end if;
  if next_status = 'released' and not exists (select 1 from public.apx_releases r where r.id = next_release and r.status = 'published') then
    raise exception 'Link a published APX release before marking this feature released.';
  end if;

  if nullif(p_feature->>'id','') is not null then
    saved_id := (p_feature->>'id')::uuid;
    select pg_catalog.to_jsonb(f), f.is_published into old_value, was_published
      from public.apx_roadmap_features f where f.id = saved_id for update;
    if old_value is null then raise exception 'Roadmap feature not found.'; end if;
  end if;

  -- Keep the published Home feature unique when an existing feature is made
  -- featured. Drafts do not take the slot until their explicit publish action.
  if coalesce((p_feature->>'is_featured')::boolean,false) and coalesce(was_published,false) then
    with displaced as (
      select f.id, pg_catalog.to_jsonb(f) as before_value
      from public.apx_roadmap_features f
      where f.id <> saved_id and f.is_featured and f.is_published and f.archived_at is null
      for update
    ), changed as (
      update public.apx_roadmap_features f
      set is_featured=false, updated_by=auth.uid(), updated_at=pg_catalog.now()
      from displaced d where f.id=d.id
      returning f.id
    )
    insert into public.apx_roadmap_audit_log(actor_id,feature_id,action,previous_value,new_value)
    select auth.uid(), c.id, 'feature_unfeatured', d.before_value,
      (select pg_catalog.to_jsonb(f) from public.apx_roadmap_features f where f.id=c.id)
    from changed c join displaced d on d.id=c.id;
  end if;

  insert into public.apx_roadmap_features (
    id,title,slug,short_description,description,category,status,icon,cover_asset,
    priority,is_featured,is_published,voting_enabled,release_window,release_reference,
    created_by,updated_by,published_at,released_at,archived_at
  ) values (
    coalesce(saved_id, pg_catalog.gen_random_uuid()), pg_catalog.btrim(p_feature->>'title'),
    pg_catalog.lower(pg_catalog.btrim(p_feature->>'slug')),
    coalesce(pg_catalog.btrim(p_feature->>'short_description'),''),
    coalesce(pg_catalog.btrim(p_feature->>'description'),''),
    coalesce(nullif(pg_catalog.btrim(p_feature->>'category'),''),'General improvements'),
    next_status, coalesce(nullif(p_feature->>'icon',''),'sparkles'),
    nullif(pg_catalog.btrim(p_feature->>'cover_asset'),''),
    coalesce(nullif(p_feature->>'priority','')::integer,100),
    coalesce((p_feature->>'is_featured')::boolean,false),
    coalesce(was_published,false), coalesce((p_feature->>'voting_enabled')::boolean,false),
    nullif(pg_catalog.btrim(p_feature->>'release_window'),''), next_release,
    coalesce((old_value->>'created_by')::uuid, auth.uid()), auth.uid(),
    case when coalesce(was_published,false) then (old_value->>'published_at')::timestamptz else null end,
    case when next_status = 'released' then coalesce((old_value->>'released_at')::timestamptz, (select r.released_at from public.apx_releases r where r.id = next_release), pg_catalog.now()) else null end,
    case when coalesce((p_feature->>'archived')::boolean,false) then coalesce((old_value->>'archived_at')::timestamptz, pg_catalog.now()) else null end
  ) on conflict (id) do update set
    title = excluded.title, slug = excluded.slug, short_description = excluded.short_description,
    description = excluded.description, category = excluded.category, status = excluded.status,
    icon = excluded.icon, cover_asset = excluded.cover_asset, priority = excluded.priority,
    is_featured = excluded.is_featured, voting_enabled = excluded.voting_enabled,
    release_window = excluded.release_window, release_reference = excluded.release_reference,
    updated_by = auth.uid(), updated_at = pg_catalog.now(), released_at = excluded.released_at,
    archived_at = excluded.archived_at
  returning id into saved_id;

  insert into public.apx_roadmap_audit_log(actor_id,feature_id,action,previous_value,new_value)
  values(auth.uid(), saved_id, case when old_value is null then 'feature_created' else 'feature_updated' end, old_value,
    (select pg_catalog.to_jsonb(f) from public.apx_roadmap_features f where f.id = saved_id));
  return saved_id;
end;
$function$;
revoke all on function public.admin_save_apx_roadmap_feature(jsonb) from public, anon;
grant execute on function public.admin_save_apx_roadmap_feature(jsonb) to authenticated;

create or replace function public.admin_publish_apx_roadmap_feature(p_feature_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare old_value jsonb; feature_row public.apx_roadmap_features%rowtype;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  select pg_catalog.to_jsonb(f) into old_value from public.apx_roadmap_features f where f.id = p_feature_id for update;
  if old_value is null then raise exception 'Roadmap draft not found.'; end if;
  if old_value->>'archived_at' is not null then raise exception 'Unarchive the feature before publishing.'; end if;
  if char_length(pg_catalog.btrim(coalesce(old_value->>'short_description',''))) < 10 then
    raise exception 'Add a clear player-facing short description before publishing.';
  end if;
  select * into feature_row from public.apx_roadmap_features where id=p_feature_id;
  if feature_row.is_featured then
    with displaced as (
      select f.id, pg_catalog.to_jsonb(f) as before_value
      from public.apx_roadmap_features f
      where f.id <> p_feature_id and f.is_featured and f.is_published and f.archived_at is null
      for update
    ), changed as (
      update public.apx_roadmap_features f
      set is_featured=false, updated_by=auth.uid(), updated_at=pg_catalog.now()
      from displaced d where f.id=d.id
      returning f.id
    )
    insert into public.apx_roadmap_audit_log(actor_id,feature_id,action,previous_value,new_value)
    select auth.uid(), c.id, 'feature_unfeatured', d.before_value,
      (select pg_catalog.to_jsonb(f) from public.apx_roadmap_features f where f.id=c.id)
    from changed c join displaced d on d.id=c.id;
  end if;
  update public.apx_roadmap_features set is_published = true, published_at = coalesce(published_at, pg_catalog.now()), updated_by = auth.uid(), updated_at = pg_catalog.now()
    where id = p_feature_id and not is_published returning * into feature_row;
  if not found then raise exception 'This feature is already published.'; end if;
  insert into public.apx_roadmap_audit_log(actor_id,feature_id,action,previous_value,new_value)
    values(auth.uid(),p_feature_id,'feature_published',old_value,pg_catalog.to_jsonb(feature_row));
end;
$function$;
revoke all on function public.admin_publish_apx_roadmap_feature(uuid) from public, anon;
grant execute on function public.admin_publish_apx_roadmap_feature(uuid) to authenticated;

create or replace function public.admin_save_apx_roadmap_task(p_id uuid, p_feature_id uuid, p_title text, p_description text, p_status text, p_display_order integer, p_is_public boolean, p_public_note text)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare saved_id uuid; old_value jsonb; task_row public.apx_roadmap_tasks%rowtype;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  if not exists(select 1 from public.apx_roadmap_features where id = p_feature_id) then raise exception 'Roadmap feature not found.'; end if;
  if char_length(pg_catalog.btrim(coalesce(p_title,''))) not between 2 and 140 or char_length(coalesce(p_description,'')) > 1200 or char_length(coalesce(p_public_note,'')) > 500 then raise exception 'Enter a valid checklist item.'; end if;
  if p_status not in ('not_started','in_progress','testing','community_beta','released','on_hold') then raise exception 'Invalid task status.'; end if;
  if p_id is not null then select pg_catalog.to_jsonb(t) into old_value from public.apx_roadmap_tasks t where t.id = p_id for update; if old_value is null then raise exception 'Checklist item not found.'; end if; end if;
  insert into public.apx_roadmap_tasks(id,feature_id,title,description,status,display_order,is_public,public_note,completed_at)
    values(coalesce(p_id,pg_catalog.gen_random_uuid()),p_feature_id,pg_catalog.btrim(p_title),coalesce(pg_catalog.btrim(p_description),''),p_status,coalesce(p_display_order,0),coalesce(p_is_public,true),nullif(pg_catalog.btrim(p_public_note),''),case when p_status='released' then coalesce((old_value->>'completed_at')::timestamptz,pg_catalog.now()) else null end)
    on conflict(id) do update set feature_id=excluded.feature_id,title=excluded.title,description=excluded.description,status=excluded.status,display_order=excluded.display_order,is_public=excluded.is_public,public_note=excluded.public_note,completed_at=excluded.completed_at,updated_at=pg_catalog.now()
    returning id into saved_id;
  select * into task_row from public.apx_roadmap_tasks where id=saved_id;
  insert into public.apx_roadmap_audit_log(actor_id,feature_id,task_id,action,previous_value,new_value)
    values(auth.uid(),p_feature_id,saved_id,case when old_value is null then 'task_created' else 'task_updated' end,old_value,pg_catalog.to_jsonb(task_row));
  return saved_id;
end;
$function$;
revoke all on function public.admin_save_apx_roadmap_task(uuid,uuid,text,text,text,integer,boolean,text) from public, anon;
grant execute on function public.admin_save_apx_roadmap_task(uuid,uuid,text,text,text,integer,boolean,text) to authenticated;

create or replace function public.admin_delete_apx_roadmap_task(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare old_value jsonb; target_feature uuid;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  select pg_catalog.to_jsonb(t), t.feature_id into old_value,target_feature from public.apx_roadmap_tasks t where t.id=p_id for update;
  if old_value is null then return; end if;
  delete from public.apx_roadmap_tasks where id=p_id;
  insert into public.apx_roadmap_audit_log(actor_id,feature_id,action,previous_value)
    values(auth.uid(),target_feature,'task_deleted',old_value);
end;
$function$;
revoke all on function public.admin_delete_apx_roadmap_task(uuid) from public, anon;
grant execute on function public.admin_delete_apx_roadmap_task(uuid) to authenticated;

create or replace function public.admin_publish_apx_roadmap_update(p_feature_id uuid, p_title text, p_body text)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare saved_id uuid; update_row public.apx_roadmap_updates%rowtype;
begin
  if not public.is_apx_feedback_admin() then raise exception using errcode = '42501', message = 'Developer access required.'; end if;
  if not exists(select 1 from public.apx_roadmap_features where id=p_feature_id and is_published and archived_at is null) then raise exception 'Publish the roadmap feature before posting an update.'; end if;
  if char_length(pg_catalog.btrim(coalesce(p_title,''))) not between 3 and 140 or char_length(pg_catalog.btrim(coalesce(p_body,''))) not between 10 and 5000 then raise exception 'Enter a valid update title and body.'; end if;
  insert into public.apx_roadmap_updates(feature_id,author_id,title,body,is_published,published_at)
    values(p_feature_id,auth.uid(),pg_catalog.btrim(p_title),pg_catalog.btrim(p_body),true,pg_catalog.now()) returning * into update_row;
  saved_id := update_row.id;
  insert into public.apx_roadmap_audit_log(actor_id,feature_id,update_id,action,new_value)
    values(auth.uid(),p_feature_id,saved_id,'update_published',pg_catalog.to_jsonb(update_row));
  return saved_id;
end;
$function$;
revoke all on function public.admin_publish_apx_roadmap_update(uuid,text,text) from public, anon;
grant execute on function public.admin_publish_apx_roadmap_update(uuid,text,text) to authenticated;

create or replace function public.get_apx_roadmap_vote_state(p_feature_ids uuid[])
returns table(feature_id uuid,vote_count bigint,has_voted boolean)
language sql stable security definer set search_path = ''
as $function$
  select f.id, count(v.user_id), coalesce(bool_or(v.user_id = auth.uid()),false)
  from public.apx_roadmap_features f
  left join public.apx_roadmap_votes v on v.feature_id=f.id
  where f.is_published and f.archived_at is null and f.id=any(coalesce(p_feature_ids,'{}'::uuid[]))
  group by f.id;
$function$;
revoke all on function public.get_apx_roadmap_vote_state(uuid[]) from public, anon;
grant execute on function public.get_apx_roadmap_vote_state(uuid[]) to authenticated;

create or replace function public.toggle_apx_roadmap_vote(p_feature_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare current_user_id uuid := auth.uid(); next_vote boolean;
begin
  if current_user_id is null then raise exception using errcode='28000',message='Sign in to vote on APX roadmap features.'; end if;
  perform 1 from public.apx_roadmap_features where id=p_feature_id and is_published and archived_at is null and voting_enabled and status <> 'released' for update;
  if not found then raise exception 'Voting is not open for this roadmap feature.'; end if;
  delete from public.apx_roadmap_votes where feature_id=p_feature_id and user_id=current_user_id;
  if found then return false; end if;
  insert into public.apx_roadmap_votes(feature_id,user_id) values(p_feature_id,current_user_id);
  return true;
end;
$function$;
revoke all on function public.toggle_apx_roadmap_vote(uuid) from public, anon;
grant execute on function public.toggle_apx_roadmap_vote(uuid) to authenticated;

create or replace function public.toggle_apx_roadmap_follow(p_feature_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare current_user_id uuid := auth.uid();
begin
  if current_user_id is null then raise exception using errcode='28000',message='Sign in to follow APX roadmap features.'; end if;
  perform 1 from public.apx_roadmap_features where id=p_feature_id and is_published and archived_at is null for update;
  if not found then raise exception 'This roadmap feature is not available to follow.'; end if;
  delete from public.apx_roadmap_follows where feature_id=p_feature_id and user_id=current_user_id;
  if found then return false; end if;
  insert into public.apx_roadmap_follows(feature_id,user_id) values(p_feature_id,current_user_id);
  return true;
end;
$function$;
revoke all on function public.toggle_apx_roadmap_follow(uuid) from public, anon;
grant execute on function public.toggle_apx_roadmap_follow(uuid) to authenticated;

create or replace function public.set_apx_roadmap_follow_preferences(p_feature_id uuid,p_preferences jsonb)
returns void language plpgsql security definer set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception using errcode='28000',message='Sign in to update roadmap notifications.'; end if;
  if pg_catalog.jsonb_typeof(p_preferences)<>'object' or not (p_preferences ?& array['status','updates','release']) then raise exception 'Choose notification preferences for statuses, updates, and releases.'; end if;
  if exists(select 1 from pg_catalog.jsonb_each(p_preferences) e where e.key not in ('status','updates','release') or e.value not in ('true'::jsonb,'false'::jsonb)) then raise exception 'Roadmap notification preferences are invalid.'; end if;
  update public.apx_roadmap_follows set notification_preferences=p_preferences
  where feature_id=p_feature_id and user_id=auth.uid();
  if not found then raise exception 'Follow this feature before changing its notification preferences.'; end if;
end;
$function$;
revoke all on function public.set_apx_roadmap_follow_preferences(uuid,jsonb) from public, anon;
grant execute on function public.set_apx_roadmap_follow_preferences(uuid,jsonb) to authenticated;

create or replace function public.touch_apx_roadmap_feature_from_child()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if tg_op in ('UPDATE','DELETE') then
    update public.apx_roadmap_features set updated_at=pg_catalog.now(),updated_by=coalesce(auth.uid(),updated_by) where id=old.feature_id;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    update public.apx_roadmap_features set updated_at=pg_catalog.now(),updated_by=coalesce(auth.uid(),updated_by) where id=new.feature_id;
  end if;
  return null;
end;
$function$;
revoke all on function public.touch_apx_roadmap_feature_from_child() from public, anon, authenticated;
create trigger apx_roadmap_tasks_touch_feature
  after insert or update or delete on public.apx_roadmap_tasks
  for each row execute function public.touch_apx_roadmap_feature_from_child();
create trigger apx_roadmap_updates_touch_feature
  after insert on public.apx_roadmap_updates
  for each row execute function public.touch_apx_roadmap_feature_from_child();

-- Notifications use the existing inbox and unique event constraint. Updates
-- are sent once per followed feature event and respect each user's settings.
alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (kind in (
  'friend_request_received','friend_request_accepted','message','community','feedback_received','feedback_status_changed',
  'feedback_reply','suggestion_status_changed','suggestion_shipped','release_published','developer_bug_report',
  'developer_critical_bug','developer_suggestion','developer_feedback_reply','team_invitation','team_announcement',
  'team_application_received','team_application_decision','team_scrim','team_role_changed','economy_reward','economy_level',
  'economy_achievement','economy_purchase','economy_event','roadmap_update','roadmap_release'
));

create or replace function public.notify_apx_roadmap_feature_followers()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare notice_kind text; notice_event uuid; preference_key text;
begin
  if not new.is_published or new.archived_at is not null then return new; end if;
  if tg_op='UPDATE' and old.status is distinct from new.status then
    notice_kind := case when new.status='released' then 'roadmap_release' else 'roadmap_update' end;
    preference_key := case when new.status='released' then 'release' else 'status' end;
    notice_event := pg_catalog.gen_random_uuid();
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
      select f.user_id,new.updated_by,notice_kind,notice_event from public.apx_roadmap_follows f
      where f.feature_id=new.id and coalesce((f.notification_preferences->>preference_key)::boolean,true)
      on conflict(recipient_id,kind,event_id) do nothing;
  elsif tg_op='UPDATE' and old.is_published is distinct from new.is_published then
    notice_kind := case when new.status='released' then 'roadmap_release' else 'roadmap_update' end;
    preference_key := case when new.status='released' then 'release' else 'status' end;
    notice_event := pg_catalog.gen_random_uuid();
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
      select f.user_id,new.updated_by,notice_kind,notice_event from public.apx_roadmap_follows f
      where f.feature_id=new.id and coalesce((f.notification_preferences->>preference_key)::boolean,true)
      on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.notify_apx_roadmap_feature_followers() from public, anon, authenticated;
create trigger apx_roadmap_feature_notifications
  after update on public.apx_roadmap_features
  for each row execute function public.notify_apx_roadmap_feature_followers();

create or replace function public.notify_apx_roadmap_update_followers()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.is_published then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
      select f.user_id,new.author_id,'roadmap_update',new.id from public.apx_roadmap_follows f
      where f.feature_id=new.feature_id and coalesce((f.notification_preferences->>'updates')::boolean,true)
      on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.notify_apx_roadmap_update_followers() from public, anon, authenticated;
create trigger apx_roadmap_update_notifications
  after insert on public.apx_roadmap_updates
  for each row execute function public.notify_apx_roadmap_update_followers();

-- Status/task edits and publishing immediately reach open app sessions; RLS
-- still filters all change payloads to published/public rows for players.
do $publication$
begin
  if exists(select 1 from pg_catalog.pg_publication where pubname='supabase_realtime') then
    if not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='apx_roadmap_features') then alter publication supabase_realtime add table public.apx_roadmap_features; end if;
    if not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='apx_roadmap_tasks') then alter publication supabase_realtime add table public.apx_roadmap_tasks; end if;
    if not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='apx_roadmap_updates') then alter publication supabase_realtime add table public.apx_roadmap_updates; end if;
  end if;
end;
$publication$;

commit;
