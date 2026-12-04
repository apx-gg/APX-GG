begin;

-- APX Communities foundation. This migration creates the persistent community
-- workspace, memberships, channels, messages, join requests, invitations and
-- moderation audit trail. All membership mutations go through SECURITY DEFINER
-- functions so frontend state can never grant access.

create table public.apx_communities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 48),
  handle text not null unique check (handle = lower(handle) and handle ~ '^[a-z0-9][a-z0-9-]{2,31}$'),
  description text not null default '' check (char_length(description) <= 500),
  kind text not null default 'social' check (kind in ('friends','competitive','social','creator','game','interest','esports','casual')),
  visibility text not null default 'public' check (visibility in ('public','private','restricted')),
  primary_game text not null default '',
  language text not null default 'en' check (char_length(language) between 2 and 12),
  region text not null default '' check (char_length(region) <= 80),
  guidelines text not null default '' check (char_length(guidelines) <= 6000),
  tags text[] not null default '{}',
  icon_path text,
  banner_path text,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint apx_communities_tags_limit check (cardinality(tags) <= 10)
);
create index apx_communities_discovery on public.apx_communities(visibility, status, created_at desc);
create index apx_communities_game on public.apx_communities(primary_game, kind, created_at desc);
create index apx_communities_owner on public.apx_communities(owner_id, created_at desc);

create table public.apx_community_members (
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','moderator','member')),
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index apx_community_members_user on public.apx_community_members(user_id, joined_at desc);
create index apx_community_members_community on public.apx_community_members(community_id, joined_at);

create table public.apx_community_join_requests (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null default '' check (char_length(message) <= 500),
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text not null default '' check (char_length(review_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index apx_community_join_requests_pending
  on public.apx_community_join_requests(community_id,user_id) where status='pending';
create index apx_community_join_requests_inbox on public.apx_community_join_requests(community_id,status,created_at desc);
create index apx_community_join_requests_user on public.apx_community_join_requests(user_id,created_at desc);

create table public.apx_community_categories (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 40),
  position integer not null default 0,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (community_id,name),
  unique (id,community_id)
);
create index apx_community_categories_order on public.apx_community_categories(community_id,position,id);

create table public.apx_community_channels (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  category_id uuid not null,
  name text not null check (name ~ '^[a-z0-9][a-z0-9-]{1,31}$'),
  description text not null default '' check (char_length(description) <= 240),
  channel_type text not null default 'text' check (channel_type in ('text','announcement')),
  position integer not null default 0,
  archived_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint apx_community_channel_category_same_community
    foreign key (category_id,community_id) references public.apx_community_categories(id,community_id) on delete cascade,
  unique (id,community_id),
  unique (community_id,name)
);
create index apx_community_channels_order on public.apx_community_channels(community_id,category_id,position,id);

create table public.apx_community_messages (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  channel_id uuid not null,
  author_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint apx_community_message_channel_same_community
    foreign key (channel_id,community_id) references public.apx_community_channels(id,community_id) on delete cascade
);
create index apx_community_messages_channel on public.apx_community_messages(channel_id,created_at desc,id desc);
create index apx_community_messages_author on public.apx_community_messages(author_id,created_at desc);

create table public.apx_community_invites (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  invitee_id uuid references public.profiles(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  expires_at timestamptz not null default now() + interval '7 days',
  max_uses integer not null default 1 check (max_uses between 1 and 500),
  use_count integer not null default 0 check (use_count >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint apx_community_invite_expiry check (expires_at > created_at),
  constraint apx_community_invite_use_count check (use_count <= max_uses)
);
create unique index apx_community_invites_one_targeted_pending
  on public.apx_community_invites(community_id,invitee_id)
  where invitee_id is not null and revoked_at is null and use_count < max_uses;
create index apx_community_invites_inbox on public.apx_community_invites(invitee_id,created_at desc) where revoked_at is null;

create table public.apx_community_audit (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_user_id uuid references public.profiles(id) on delete set null,
  resource_type text not null default '',
  resource_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index apx_community_audit_history on public.apx_community_audit(community_id,created_at desc);

create table public.apx_community_reports (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  message_id uuid references public.apx_community_messages(id) on delete set null,
  reason text not null check (char_length(btrim(reason)) between 8 and 1000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  resolution text not null default '' check (char_length(resolution) <= 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index apx_community_reports_queue on public.apx_community_reports(community_id,status,created_at desc);
create index apx_community_reports_reporter on public.apx_community_reports(reporter_id,created_at desc);

alter table public.apx_communities enable row level security;
alter table public.apx_community_members enable row level security;
alter table public.apx_community_join_requests enable row level security;
alter table public.apx_community_categories enable row level security;
alter table public.apx_community_channels enable row level security;
alter table public.apx_community_messages enable row level security;
alter table public.apx_community_invites enable row level security;
alter table public.apx_community_audit enable row level security;
alter table public.apx_community_reports enable row level security;

revoke all on table public.apx_communities,public.apx_community_members,public.apx_community_join_requests,
  public.apx_community_categories,public.apx_community_channels,public.apx_community_messages,
  public.apx_community_invites,public.apx_community_audit,public.apx_community_reports
  from public,anon,authenticated;
grant select on public.apx_communities,public.apx_community_members,public.apx_community_categories,
  public.apx_community_channels,public.apx_community_messages to authenticated;
grant update (name,description,kind,visibility,primary_game,language,region,guidelines,tags,icon_path,banner_path,updated_at)
  on public.apx_communities to authenticated;
grant insert on public.apx_community_messages to authenticated;
grant update (body,edited_at) on public.apx_community_messages to authenticated;
grant select on public.apx_community_join_requests,public.apx_community_invites,public.apx_community_audit to authenticated;
grant insert (community_id,reporter_id,target_user_id,message_id,reason)
  on public.apx_community_reports to authenticated;
grant select (id,community_id,reporter_id,target_user_id,message_id,reason,status,reviewed_by,resolution,created_at,resolved_at)
  on public.apx_community_reports to authenticated;
grant update (status,reviewed_by,resolution,resolved_at) on public.apx_community_reports to authenticated;

create or replace function public.apx_community_is_member(p_community_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.apx_community_members m where m.community_id=p_community_id and m.user_id=(select auth.uid())) $$;
revoke all on function public.apx_community_is_member(uuid) from public,anon;
grant execute on function public.apx_community_is_member(uuid) to authenticated;

create or replace function public.apx_community_role(p_community_id uuid)
returns text language sql stable security definer set search_path = ''
as $$ select m.role from public.apx_community_members m where m.community_id=p_community_id and m.user_id=(select auth.uid()) $$;
revoke all on function public.apx_community_role(uuid) from public,anon;
grant execute on function public.apx_community_role(uuid) to authenticated;

create or replace function public.apx_community_can_manage(p_community_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.apx_community_role(p_community_id) in ('owner','admin'),false) $$;
revoke all on function public.apx_community_can_manage(uuid) from public,anon;
grant execute on function public.apx_community_can_manage(uuid) to authenticated;

create or replace function public.apx_community_can_moderate(p_community_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.apx_community_role(p_community_id) in ('owner','admin','moderator'),false) $$;
revoke all on function public.apx_community_can_moderate(uuid) from public,anon;
grant execute on function public.apx_community_can_moderate(uuid) to authenticated;

create or replace function public.apx_community_can_view(p_community_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.apx_communities c where c.id=p_community_id and c.status='active' and (c.visibility in ('public','restricted') or public.apx_community_is_member(c.id))) $$;
revoke all on function public.apx_community_can_view(uuid) from public,anon;
grant execute on function public.apx_community_can_view(uuid) to authenticated;

create or replace function public.apx_community_blocked(p_target_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.user_blocks b where ((b.blocker_id=(select auth.uid()) and b.blocked_id=p_target_id) or (b.blocker_id=p_target_id and b.blocked_id=(select auth.uid())))) $$;
revoke all on function public.apx_community_blocked(uuid) from public,anon;
grant execute on function public.apx_community_blocked(uuid) to authenticated;

drop policy if exists "Community discovery respects visibility" on public.apx_communities;
create policy "Community discovery respects visibility" on public.apx_communities for select to authenticated
  using (status='active' and (visibility in ('public','restricted') or public.apx_community_is_member(id)));
drop policy if exists "Community managers update community details" on public.apx_communities;
create policy "Community managers update community details" on public.apx_communities for update to authenticated
  using (public.apx_community_can_manage(id)) with check (public.apx_community_can_manage(id));

drop policy if exists "Visible community rosters respect blocks" on public.apx_community_members;
create policy "Visible community rosters respect blocks" on public.apx_community_members for select to authenticated
  using (public.apx_community_can_view(community_id) and not public.apx_community_blocked(user_id));
drop policy if exists "Members read community categories" on public.apx_community_categories;
create policy "Members read community categories" on public.apx_community_categories for select to authenticated
  using (public.apx_community_can_view(community_id));
drop policy if exists "Visible community channels" on public.apx_community_channels;
create policy "Visible community channels" on public.apx_community_channels for select to authenticated
  using (archived_at is null and public.apx_community_can_view(community_id));
drop policy if exists "Members read community join requests" on public.apx_community_join_requests;
create policy "Members read community join requests" on public.apx_community_join_requests for select to authenticated
  using (user_id=(select auth.uid()) or public.apx_community_can_manage(community_id));
drop policy if exists "Invitees and managers read community invites" on public.apx_community_invites;
create policy "Invitees and managers read community invites" on public.apx_community_invites for select to authenticated
  using ((invitee_id=(select auth.uid()) and revoked_at is null) or public.apx_community_can_manage(community_id));
drop policy if exists "Managers read community audit" on public.apx_community_audit;
create policy "Managers read community audit" on public.apx_community_audit for select to authenticated
  using (public.apx_community_can_moderate(community_id));
drop policy if exists "Members report community content" on public.apx_community_reports;
create policy "Members report community content" on public.apx_community_reports for insert to authenticated
  with check (reporter_id=(select auth.uid()) and public.apx_community_is_member(community_id));
drop policy if exists "Reporters and moderators read community reports" on public.apx_community_reports;
create policy "Reporters and moderators read community reports" on public.apx_community_reports for select to authenticated
  using (reporter_id=(select auth.uid()) or public.apx_community_can_moderate(community_id));
drop policy if exists "Moderators resolve community reports" on public.apx_community_reports;
create policy "Moderators resolve community reports" on public.apx_community_reports for update to authenticated
  using (public.apx_community_can_moderate(community_id)) with check (public.apx_community_can_moderate(community_id) and reviewed_by=(select auth.uid()));

drop policy if exists "Members read permitted community messages" on public.apx_community_messages;
create policy "Members read permitted community messages" on public.apx_community_messages for select to authenticated
  using (public.apx_community_can_view(community_id) and not public.apx_community_blocked(author_id));
drop policy if exists "Members write community messages" on public.apx_community_messages;
create policy "Members write community messages" on public.apx_community_messages for insert to authenticated
  with check (
    author_id=(select auth.uid())
    and public.apx_community_is_member(community_id)
    and not public.apx_community_blocked(author_id)
    and exists(select 1 from public.apx_community_channels c where c.id=channel_id and c.community_id=apx_community_messages.community_id and c.archived_at is null and (c.channel_type='text' or public.apx_community_can_manage(c.community_id)))
  );
drop policy if exists "Authors may edit recent community messages" on public.apx_community_messages;
create policy "Authors may edit recent community messages" on public.apx_community_messages for update to authenticated
  using (author_id=(select auth.uid()) and deleted_at is null and created_at>now()-interval '15 minutes' and public.apx_community_is_member(community_id))
  with check (author_id=(select auth.uid()) and public.apx_community_is_member(community_id));

create or replace function public.apx_list_communities(
  p_scope text default 'discover', p_search text default '', p_game text default '', p_kind text default '',
  p_sort text default 'recent', p_limit integer default 24, p_offset integer default 0
)
returns table (
  id uuid, owner_id uuid, name text, handle text, description text, kind text, visibility text,
  primary_game text, language text, region text, guidelines text, tags text[], icon_path text, banner_path text,
  created_at timestamptz, member_count bigint, viewer_is_member boolean, viewer_role text, viewer_request_status text
)
language sql stable security definer set search_path = ''
as $function$
  select c.id,c.owner_id,c.name,c.handle,c.description,c.kind,c.visibility,c.primary_game,c.language,c.region,c.guidelines,c.tags,c.icon_path,c.banner_path,c.created_at,
    (select count(*) from public.apx_community_members m where m.community_id=c.id) as member_count,
    exists(select 1 from public.apx_community_members mine where mine.community_id=c.id and mine.user_id=(select auth.uid())) as viewer_is_member,
    (select mine.role from public.apx_community_members mine where mine.community_id=c.id and mine.user_id=(select auth.uid())) as viewer_role,
    (select r.status from public.apx_community_join_requests r where r.community_id=c.id and r.user_id=(select auth.uid()) and r.status='pending' order by r.created_at desc limit 1) as viewer_request_status
  from public.apx_communities c
  where c.status='active'
    and case when p_scope='joined'
      then exists(select 1 from public.apx_community_members mine where mine.community_id=c.id and mine.user_id=(select auth.uid()))
      else c.visibility in ('public','restricted') end
    and (coalesce(btrim(p_search),'')='' or c.name ilike '%'||btrim(p_search)||'%' or c.handle ilike '%'||btrim(p_search)||'%' or c.description ilike '%'||btrim(p_search)||'%')
    and (coalesce(btrim(p_game),'')='' or c.primary_game=p_game)
    and (coalesce(btrim(p_kind),'')='' or c.kind=p_kind)
  order by
    case when p_sort='members' then (select count(*) from public.apx_community_members m where m.community_id=c.id) end desc nulls last,
    case when p_sort<>'members' then c.created_at end desc nulls last,
    c.id
  limit greatest(1,least(coalesce(p_limit,24),50)) offset greatest(0,coalesce(p_offset,0));
$function$;
revoke all on function public.apx_list_communities(text,text,text,text,text,integer,integer) from public,anon;
grant execute on function public.apx_list_communities(text,text,text,text,text,integer,integer) to authenticated;

create or replace function public.apx_get_community_context(p_handle text)
returns table (
  id uuid, owner_id uuid, name text, handle text, description text, kind text, visibility text,
  primary_game text, language text, region text, guidelines text, tags text[], icon_path text, banner_path text,
  created_at timestamptz, member_count bigint, viewer_is_member boolean, viewer_role text, viewer_request_status text
)
language sql stable security definer set search_path = ''
as $function$
  select c.id,c.owner_id,c.name,c.handle,c.description,c.kind,c.visibility,c.primary_game,c.language,c.region,c.guidelines,c.tags,c.icon_path,c.banner_path,c.created_at,
    (select count(*) from public.apx_community_members m where m.community_id=c.id),
    exists(select 1 from public.apx_community_members mine where mine.community_id=c.id and mine.user_id=(select auth.uid())),
    (select mine.role from public.apx_community_members mine where mine.community_id=c.id and mine.user_id=(select auth.uid())),
    (select r.status from public.apx_community_join_requests r where r.community_id=c.id and r.user_id=(select auth.uid()) and r.status='pending' order by r.created_at desc limit 1)
  from public.apx_communities c
  where c.handle=lower(btrim(p_handle)) and c.status='active'
    and (c.visibility in ('public','restricted') or exists(select 1 from public.apx_community_members m where m.community_id=c.id and m.user_id=(select auth.uid())))
  limit 1;
$function$;
revoke all on function public.apx_get_community_context(text) from public,anon;
grant execute on function public.apx_get_community_context(text) to authenticated;

create or replace function public.apx_create_community(
  p_name text,p_handle text,p_description text default '',p_kind text default 'social',p_visibility text default 'public',
  p_primary_game text default '',p_language text default 'en',p_region text default '',p_guidelines text default '',p_tags text[] default '{}'
)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); new_community_id uuid; category_id uuid; normalized_handle text:=lower(btrim(p_handle)); clean_tags text[];
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to create a community'; end if;
  if char_length(btrim(coalesce(p_name,''))) not between 2 and 48 then raise exception using errcode='22023',message='Community name must be 2–48 characters'; end if;
  if normalized_handle !~ '^[a-z0-9][a-z0-9-]{2,31}$' then raise exception using errcode='22023',message='Community handle must be 3–32 letters, numbers, or hyphens'; end if;
  if normalized_handle=any(array['admin','administrator','moderator','staff','apx','support','help','security','billing','communities','community','settings','roadmap','teams']) then raise exception using errcode='22023',message='This community handle is reserved'; end if;
  if p_kind not in ('friends','competitive','social','creator','game','interest','esports','casual') then raise exception using errcode='22023',message='Choose a supported community type'; end if;
  if p_visibility not in ('public','private','restricted') then raise exception using errcode='22023',message='Choose a supported community visibility'; end if;
  if char_length(coalesce(p_description,''))>500 or char_length(coalesce(p_guidelines,''))>6000 then raise exception using errcode='22023',message='Community description or guidelines are too long'; end if;
  if char_length(coalesce(p_language,'en')) not between 2 and 12 or char_length(coalesce(p_region,''))>80 or char_length(coalesce(p_primary_game,''))>48 then raise exception using errcode='22023',message='Community language, region, or game value is invalid'; end if;
  if cardinality(coalesce(p_tags,'{}'))>10 then raise exception using errcode='22023',message='Choose no more than 10 community tags'; end if;
  select coalesce(array_agg(distinct lower(btrim(t))), '{}') into clean_tags
    from unnest(coalesce(p_tags,'{}')) as t where btrim(t)<>'';
  if exists(select 1 from public.apx_communities c where c.handle=normalized_handle) then raise exception using errcode='23505',message='That community handle is already in use'; end if;
  if (select count(*) from public.apx_communities c where c.owner_id=caller and c.created_at>now()-interval '24 hours')>=3 then raise exception using errcode='54000',message='You have reached the daily community creation limit'; end if;
  insert into public.apx_communities(owner_id,name,handle,description,kind,visibility,primary_game,language,region,guidelines,tags)
  values(caller,btrim(p_name),normalized_handle,btrim(coalesce(p_description,'')),p_kind,p_visibility,btrim(coalesce(p_primary_game,'')),lower(btrim(coalesce(p_language,'en'))),btrim(coalesce(p_region,'')),btrim(coalesce(p_guidelines,'')),clean_tags)
  returning id into new_community_id;
  insert into public.apx_community_members(community_id,user_id,role) values(new_community_id,caller,'owner');
  insert into public.apx_community_categories(community_id,name,position,created_by) values(new_community_id,'The Lobby',0,caller) returning id into category_id;
  insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
  values(new_community_id,category_id,'general','The community conversation','text',0,caller),
        (new_community_id,category_id,'announcements','Important community updates','announcement',1,caller);
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id)
  values(new_community_id,caller,'community_created','community',new_community_id);
  return new_community_id;
end;
$function$;
revoke all on function public.apx_create_community(text,text,text,text,text,text,text,text,text,text[]) from public,anon;
grant execute on function public.apx_create_community(text,text,text,text,text,text,text,text,text,text[]) to authenticated;

create or replace function public.apx_request_community_membership(p_community_id uuid,p_message text default '')
returns text language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); community public.apx_communities%rowtype;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to join a community'; end if;
  if char_length(coalesce(p_message,''))>500 then raise exception using errcode='22023',message='Join message must be 500 characters or fewer'; end if;
  select * into community from public.apx_communities c where c.id=p_community_id and c.status='active' for share;
  if not found then raise exception using errcode='P0002',message='Community not found'; end if;
  if exists(select 1 from public.apx_community_members m where m.community_id=community.id and m.user_id=caller) then return 'joined'; end if;
  if exists(select 1 from public.user_blocks b where b.blocker_id=caller and b.blocked_id=community.owner_id) or exists(select 1 from public.user_blocks b where b.blocker_id=community.owner_id and b.blocked_id=caller) then
    raise exception using errcode='42501',message='You cannot join this community';
  end if;
  if community.visibility='private' then raise exception using errcode='42501',message='This community is invite-only'; end if;
  if community.visibility='restricted' then
    insert into public.apx_community_join_requests(community_id,user_id,message) values(community.id,caller,btrim(coalesce(p_message,'')))
      on conflict (community_id,user_id) where status='pending' do update set message=excluded.message,updated_at=now();
    return 'request_pending';
  end if;
  insert into public.apx_community_members(community_id,user_id,role) values(community.id,caller,'member') on conflict do nothing;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type)
  values(community.id,caller,'member_joined',caller,'member');
  return 'joined';
end;
$function$;
revoke all on function public.apx_request_community_membership(uuid,text) from public,anon;
grant execute on function public.apx_request_community_membership(uuid,text) to authenticated;

create or replace function public.apx_decide_community_join_request(p_request_id uuid,p_approved boolean,p_note text default '')
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); request_row public.apx_community_join_requests%rowtype;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to review requests'; end if;
  select * into request_row from public.apx_community_join_requests r where r.id=p_request_id for update;
  if not found or not public.apx_community_can_manage(request_row.community_id) then raise exception using errcode='42501',message='You cannot review this community request'; end if;
  if request_row.status<>'pending' then raise exception using errcode='55000',message='This request has already been reviewed'; end if;
  if p_approved then
    if exists(select 1 from public.user_blocks b where b.blocker_id=caller and b.blocked_id=request_row.user_id) or exists(select 1 from public.user_blocks b where b.blocker_id=request_row.user_id and b.blocked_id=caller) then raise exception using errcode='42501',message='This player cannot be approved'; end if;
    insert into public.apx_community_members(community_id,user_id,role) values(request_row.community_id,request_row.user_id,'member') on conflict do nothing;
  end if;
  update public.apx_community_join_requests set status=case when p_approved then 'approved' else 'declined' end,reviewed_by=caller,review_note=btrim(coalesce(p_note,'')),updated_at=now() where id=request_row.id;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type,resource_id,details)
  values(request_row.community_id,caller,case when p_approved then 'join_request_approved' else 'join_request_declined' end,request_row.user_id,'join_request',request_row.id,jsonb_build_object('note',left(coalesce(p_note,''),500)));
end;
$function$;
revoke all on function public.apx_decide_community_join_request(uuid,boolean,text) from public,anon;
grant execute on function public.apx_decide_community_join_request(uuid,boolean,text) to authenticated;

create or replace function public.apx_leave_community(p_community_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); caller_role text;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to leave a community'; end if;
  select m.role into caller_role from public.apx_community_members m where m.community_id=p_community_id and m.user_id=caller for update;
  if caller_role is null then return; end if;
  if caller_role='owner' then raise exception using errcode='42501',message='The owner must transfer ownership before leaving'; end if;
  delete from public.apx_community_members where community_id=p_community_id and user_id=caller;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type)
  values(p_community_id,caller,'member_left',caller,'member');
end;
$function$;
revoke all on function public.apx_leave_community(uuid) from public,anon;
grant execute on function public.apx_leave_community(uuid) to authenticated;

create or replace function public.apx_update_community_member_role(p_community_id uuid,p_user_id uuid,p_role text)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); previous_role text;
begin
  if caller is null or public.apx_community_role(p_community_id)<>'owner' then raise exception using errcode='42501',message='Only the community owner can assign staff roles'; end if;
  if p_role not in ('admin','moderator','member') then raise exception using errcode='22023',message='Choose a supported member role'; end if;
  select m.role into previous_role from public.apx_community_members m where m.community_id=p_community_id and m.user_id=p_user_id for update;
  if previous_role is null or previous_role='owner' or p_user_id=caller then raise exception using errcode='42501',message='This member role cannot be changed'; end if;
  update public.apx_community_members set role=p_role where community_id=p_community_id and user_id=p_user_id;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type,details)
  values(p_community_id,caller,'member_role_changed',p_user_id,'member',jsonb_build_object('from',previous_role,'to',p_role));
end;
$function$;
revoke all on function public.apx_update_community_member_role(uuid,uuid,text) from public,anon;
grant execute on function public.apx_update_community_member_role(uuid,uuid,text) to authenticated;

create or replace function public.apx_create_community_invite(p_community_id uuid,p_username text default null,p_max_uses integer default 1)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); target uuid; invite_token uuid; invite_id uuid;
begin
  if caller is null or not public.apx_community_can_manage(p_community_id) then raise exception using errcode='42501',message='Only community owners and admins can invite players'; end if;
  if coalesce(p_max_uses,1) not between 1 and 100 then raise exception using errcode='22023',message='Invite links can allow 1–100 uses'; end if;
  if nullif(btrim(coalesce(p_username,'')),'') is not null then
    select p.id into target from public.profiles p where p.username=lower(regexp_replace(btrim(p_username),'^@',''));
    if target is null then raise exception using errcode='P0002',message='APX player not found'; end if;
    if target=caller then raise exception using errcode='22023',message='You are already the community owner'; end if;
    if exists(select 1 from public.user_blocks b where (b.blocker_id=caller and b.blocked_id=target) or (b.blocker_id=target and b.blocked_id=caller)) then raise exception using errcode='42501',message='This player cannot be invited'; end if;
    if exists(select 1 from public.apx_community_members m where m.community_id=p_community_id and m.user_id=target) then raise exception using errcode='23505',message='This player is already a member'; end if;
  end if;
  update public.apx_community_invites set revoked_at=now() where community_id=p_community_id and invitee_id=target and revoked_at is null and use_count<max_uses;
  insert into public.apx_community_invites(community_id,invitee_id,created_by,max_uses) values(p_community_id,target,caller,p_max_uses) returning token,id into invite_token,invite_id;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type,resource_id)
  values(p_community_id,caller,'invite_created',target,'invite',invite_id);
  return invite_token;
end;
$function$;
revoke all on function public.apx_create_community_invite(uuid,text,integer) from public,anon;
grant execute on function public.apx_create_community_invite(uuid,text,integer) to authenticated;

create or replace function public.apx_preview_community_invite(p_invite_id uuid default null,p_token uuid default null)
returns table(invite_id uuid,token uuid,community_id uuid,community_name text,community_handle text,community_description text,community_kind text,expires_at timestamptz,invitee_id uuid)
language sql stable security definer set search_path = '' as $function$
  select i.id,i.token,c.id,c.name,c.handle,c.description,c.kind,i.expires_at,i.invitee_id
  from public.apx_community_invites i join public.apx_communities c on c.id=i.community_id
  where c.status='active' and i.revoked_at is null and i.expires_at>now() and i.use_count<i.max_uses
    and (i.invitee_id is null or i.invitee_id=(select auth.uid()))
    and ((p_invite_id is not null and i.id=p_invite_id) or (p_token is not null and i.token=p_token))
  limit 1;
$function$;
revoke all on function public.apx_preview_community_invite(uuid,uuid) from public,anon;
grant execute on function public.apx_preview_community_invite(uuid,uuid) to authenticated;

create or replace function public.apx_accept_community_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); invite_row public.apx_community_invites%rowtype;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to accept this invitation'; end if;
  select * into invite_row from public.apx_community_invites i where i.token=p_token and i.revoked_at is null and i.expires_at>now() and i.use_count<i.max_uses for update;
  if not found or (invite_row.invitee_id is not null and invite_row.invitee_id<>caller) then raise exception using errcode='42501',message='This invitation is invalid, expired, or intended for another player'; end if;
  if not exists(select 1 from public.apx_communities c where c.id=invite_row.community_id and c.status='active') then raise exception using errcode='P0002',message='Community not found'; end if;
  if exists(select 1 from public.user_blocks b where (b.blocker_id=caller and b.blocked_id=invite_row.created_by) or (b.blocker_id=invite_row.created_by and b.blocked_id=caller)) then raise exception using errcode='42501',message='You cannot accept this invitation'; end if;
  insert into public.apx_community_members(community_id,user_id,role) values(invite_row.community_id,caller,'member') on conflict do nothing;
  update public.apx_community_invites set use_count=use_count+1 where id=invite_row.id;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type,resource_id)
  values(invite_row.community_id,caller,'invite_accepted',caller,'invite',invite_row.id);
  return invite_row.community_id;
end;
$function$;
revoke all on function public.apx_accept_community_invite(uuid) from public,anon;
grant execute on function public.apx_accept_community_invite(uuid) to authenticated;

create or replace function public.apx_create_community_channel(p_community_id uuid,p_name text,p_description text default '',p_type text default 'text')
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); clean_name text:=lower(regexp_replace(btrim(p_name),'\s+','-','g')); category uuid; channel_id uuid;
begin
  if caller is null or not public.apx_community_can_manage(p_community_id) then raise exception using errcode='42501',message='Only community owners and admins can create channels'; end if;
  if clean_name !~ '^[a-z0-9][a-z0-9-]{1,31}$' then raise exception using errcode='22023',message='Channel names must be 2–32 letters, numbers, or hyphens'; end if;
  if p_type not in ('text','announcement') then raise exception using errcode='22023',message='Choose a supported channel type'; end if;
  if char_length(coalesce(p_description,''))>240 then raise exception using errcode='22023',message='Channel description must be 240 characters or fewer'; end if;
  select c.id into category from public.apx_community_categories c where c.community_id=p_community_id order by c.position,c.created_at limit 1;
  if category is null then raise exception using errcode='P0002',message='Community category not found'; end if;
  insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
  select p_community_id,category,clean_name,btrim(coalesce(p_description,'')),p_type,coalesce(max(ch.position),-1)+1,caller
  from public.apx_community_channels ch where ch.community_id=p_community_id returning id into channel_id;
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id,details)
  values(p_community_id,caller,'channel_created','channel',channel_id,jsonb_build_object('name',clean_name,'type',p_type));
  return channel_id;
end;
$function$;
revoke all on function public.apx_create_community_channel(uuid,text,text,text) from public,anon;
grant execute on function public.apx_create_community_channel(uuid,text,text,text) to authenticated;

create or replace function public.apx_moderate_community_message(p_message_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); message_row public.apx_community_messages%rowtype;
begin
  select * into message_row from public.apx_community_messages m where m.id=p_message_id for update;
  if not found or not public.apx_community_can_moderate(message_row.community_id) then raise exception using errcode='42501',message='You cannot moderate this message'; end if;
  if char_length(btrim(coalesce(p_reason,'')))<3 or char_length(p_reason)>500 then raise exception using errcode='22023',message='Enter a moderation reason between 3 and 500 characters'; end if;
  update public.apx_community_messages set body='Message removed by a moderator.',deleted_at=now(),deleted_by=caller where id=p_message_id and deleted_at is null;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type,resource_id,details)
  values(message_row.community_id,caller,'message_removed',message_row.author_id,'message',message_row.id,jsonb_build_object('reason',left(btrim(p_reason),500)));
end;
$function$;
revoke all on function public.apx_moderate_community_message(uuid,text) from public,anon;
grant execute on function public.apx_moderate_community_message(uuid,text) to authenticated;

create or replace function public.apx_report_community_message(p_message_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); message_row public.apx_community_messages%rowtype; report_id uuid;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to report community content'; end if;
  select * into message_row from public.apx_community_messages m where m.id=p_message_id and m.deleted_at is null;
  if not found or not public.apx_community_is_member(message_row.community_id) then raise exception using errcode='42501',message='This message is not available to report'; end if;
  if message_row.author_id=caller then raise exception using errcode='22023',message='You cannot report your own message'; end if;
  insert into public.apx_community_reports(community_id,reporter_id,target_user_id,message_id,reason)
  values(message_row.community_id,caller,message_row.author_id,message_row.id,btrim(p_reason)) returning id into report_id;
  return report_id;
end;
$function$;
revoke all on function public.apx_report_community_message(uuid,text) from public,anon;
grant execute on function public.apx_report_community_message(uuid,text) to authenticated;

-- The existing notifications inbox remains the single notification source.
alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (kind in (
  'friend_request_received','friend_request_accepted','message','community','community_invitation',
  'community_join_request','community_join_approved','community_join_declined',
  'feedback_received','feedback_status_changed','feedback_reply','suggestion_status_changed','suggestion_shipped',
  'release_published','developer_bug_report','developer_critical_bug','developer_suggestion','developer_feedback_reply',
  'team_invitation','team_announcement','team_application_received','team_application_decision','team_scrim','team_role_changed',
  'economy_reward','economy_level','economy_achievement','economy_purchase','economy_event','roadmap_update','roadmap_release'
));

create or replace function public.apx_notify_community_invite()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  if new.invitee_id is not null then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    values(new.invitee_id,new.created_by,'community_invitation',new.id)
    on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.apx_notify_community_invite() from public,anon,authenticated;
create trigger apx_community_invite_notification after insert on public.apx_community_invites
  for each row execute function public.apx_notify_community_invite();

create or replace function public.apx_notify_community_join_request()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
  select m.user_id,new.user_id,'community_join_request',new.id
  from public.apx_community_members m where m.community_id=new.community_id and m.role in ('owner','admin')
  on conflict(recipient_id,kind,event_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.apx_notify_community_join_request() from public,anon,authenticated;
create trigger apx_community_join_request_notification after insert on public.apx_community_join_requests
  for each row execute function public.apx_notify_community_join_request();

create or replace function public.apx_notify_community_join_decision()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  if old.status='pending' and new.status in ('approved','declined') then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    values(new.user_id,new.reviewed_by,case when new.status='approved' then 'community_join_approved' else 'community_join_declined' end,new.id)
    on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.apx_notify_community_join_decision() from public,anon,authenticated;
create trigger apx_community_join_decision_notification after update of status on public.apx_community_join_requests
  for each row execute function public.apx_notify_community_join_decision();

-- One private bucket; public community previews receive short-lived signed URLs
-- through RLS rather than exposing private community media globally.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('apx-community-assets','apx-community-assets',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Community members view community assets" on storage.objects;
create policy "Community members view community assets" on storage.objects for select to authenticated
  using (bucket_id='apx-community-assets' and public.apx_community_can_view(((storage.foldername(name))[1])::uuid));
drop policy if exists "Community managers upload community assets" on storage.objects;
create policy "Community managers upload community assets" on storage.objects for insert to authenticated
  with check (bucket_id='apx-community-assets' and public.apx_community_can_manage(((storage.foldername(name))[1])::uuid) and owner_id=(select auth.uid())::text);
drop policy if exists "Community managers update community assets" on storage.objects;
create policy "Community managers update community assets" on storage.objects for update to authenticated
  using (bucket_id='apx-community-assets' and public.apx_community_can_manage(((storage.foldername(name))[1])::uuid))
  with check (bucket_id='apx-community-assets' and public.apx_community_can_manage(((storage.foldername(name))[1])::uuid) and owner_id=(select auth.uid())::text);
drop policy if exists "Community managers delete community assets" on storage.objects;
create policy "Community managers delete community assets" on storage.objects for delete to authenticated
  using (bucket_id='apx-community-assets' and public.apx_community_can_manage(((storage.foldername(name))[1])::uuid));

do $publication$
begin
  if exists(select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
    and not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='apx_community_messages') then
    alter publication supabase_realtime add table public.apx_community_messages;
  end if;
end;
$publication$;

commit;
