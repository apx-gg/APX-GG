begin;

create table public.apx_community_events (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  host_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  description text not null default '' check (char_length(description) <= 3000),
  event_type text not null check (event_type in ('game_night','scrim','tournament','watch_party','meeting','creator_stream','training','lfg_session','other')),
  game text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text not null default 'UTC',
  capacity integer check (capacity is null or capacity between 2 and 500),
  status text not null default 'scheduled' check (status in ('scheduled','cancelled','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,community_id),
  constraint apx_community_event_time_order check (ends_at > starts_at)
);
create index apx_community_events_upcoming on public.apx_community_events(community_id,starts_at) where status='scheduled';
create index apx_community_events_host on public.apx_community_events(host_id,starts_at desc);

create table public.apx_community_event_rsvps (
  event_id uuid not null,
  community_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('attending','waitlist')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id,user_id),
  foreign key (event_id,community_id) references public.apx_community_events(id,community_id) on delete cascade
);
create index apx_community_event_rsvps_community on public.apx_community_event_rsvps(community_id,event_id,status);

create table public.apx_community_lfg_posts (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.apx_communities(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  game text not null check (char_length(btrim(game)) between 2 and 48),
  platform text not null default '' check (char_length(platform) <= 48),
  region text not null default '' check (char_length(region) <= 80),
  mode text not null default '' check (char_length(mode) <= 80),
  rank_range text not null default '' check (char_length(rank_range) <= 80),
  party_size integer not null default 5 check (party_size between 2 and 10),
  mic_required boolean not null default false,
  playstyle text not null default '' check (char_length(playstyle) <= 80),
  language text not null default 'en' check (char_length(language) between 2 and 12),
  session_minutes integer not null default 120 check (session_minutes between 15 and 720),
  party_mode text not null default 'open' check (party_mode in ('open','invite_only')),
  description text not null default '' check (char_length(description) <= 1000),
  status text not null default 'open' check (status in ('open','full','closed')),
  expires_at timestamptz not null default now() + interval '12 hours',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,community_id),
  constraint apx_community_lfg_expiry check (expires_at > created_at)
);
create index apx_community_lfg_open on public.apx_community_lfg_posts(community_id,created_at desc) where status in ('open','full');
create index apx_community_lfg_expiry on public.apx_community_lfg_posts(expires_at) where status in ('open','full');
create index apx_community_lfg_creator on public.apx_community_lfg_posts(creator_id,created_at desc);

create table public.apx_community_lfg_participants (
  post_id uuid not null,
  community_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('host','joined','requested','waitlist','declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id,user_id),
  foreign key (post_id,community_id) references public.apx_community_lfg_posts(id,community_id) on delete cascade
);
create index apx_community_lfg_participants_inbox on public.apx_community_lfg_participants(community_id,user_id,status,created_at desc);

alter table public.apx_community_events enable row level security;
alter table public.apx_community_event_rsvps enable row level security;
alter table public.apx_community_lfg_posts enable row level security;
alter table public.apx_community_lfg_participants enable row level security;
revoke all on public.apx_community_events,public.apx_community_event_rsvps,public.apx_community_lfg_posts,public.apx_community_lfg_participants from public,anon,authenticated;
grant select on public.apx_community_events,public.apx_community_event_rsvps,public.apx_community_lfg_posts,public.apx_community_lfg_participants to authenticated;

create policy "Members read community events" on public.apx_community_events for select to authenticated
  using (public.apx_community_is_member(community_id) and not public.apx_community_blocked(host_id));
create policy "Members read community event RSVPs" on public.apx_community_event_rsvps for select to authenticated
  using (public.apx_community_is_member(community_id) and not public.apx_community_blocked(user_id));
create policy "Members read open LFG posts" on public.apx_community_lfg_posts for select to authenticated
  using (public.apx_community_is_member(community_id) and not public.apx_community_blocked(creator_id));
create policy "Members read LFG participants" on public.apx_community_lfg_participants for select to authenticated
  using (public.apx_community_is_member(community_id) and not public.apx_community_blocked(user_id));

create or replace function public.apx_list_community_events(p_community_id uuid,p_limit integer default 20,p_offset integer default 0)
returns table(id uuid,community_id uuid,host_id uuid,title text,description text,event_type text,game text,starts_at timestamptz,ends_at timestamptz,time_zone text,capacity integer,status text,created_at timestamptz,attending_count bigint,viewer_status text)
language sql stable security definer set search_path = '' as $function$
  select e.id,e.community_id,e.host_id,e.title,e.description,e.event_type,e.game,e.starts_at,e.ends_at,e.time_zone,e.capacity,e.status,e.created_at,
    (select count(*) from public.apx_community_event_rsvps r where r.event_id=e.id and r.status='attending'),
    (select mine.status from public.apx_community_event_rsvps mine where mine.event_id=e.id and mine.user_id=(select auth.uid()))
  from public.apx_community_events e
  where e.community_id=p_community_id and e.status='scheduled' and e.ends_at>now() and public.apx_community_is_member(e.community_id)
  order by e.starts_at,e.id
  limit greatest(1,least(coalesce(p_limit,20),50)) offset greatest(0,coalesce(p_offset,0));
$function$;
revoke all on function public.apx_list_community_events(uuid,integer,integer) from public,anon;
grant execute on function public.apx_list_community_events(uuid,integer,integer) to authenticated;

create or replace function public.apx_create_community_event(
  p_community_id uuid,p_title text,p_description text,p_event_type text,p_game text,p_starts_at timestamptz,p_ends_at timestamptz,p_time_zone text,p_capacity integer default null
)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); event_id uuid;
begin
  if caller is null or not public.apx_community_can_manage(p_community_id) then raise exception using errcode='42501',message='Only community staff can schedule events'; end if;
  if char_length(btrim(coalesce(p_title,''))) not between 3 and 100 or char_length(coalesce(p_description,''))>3000 then raise exception using errcode='22023',message='Event title or description is invalid'; end if;
  if p_event_type not in ('game_night','scrim','tournament','watch_party','meeting','creator_stream','training','lfg_session','other') then raise exception using errcode='22023',message='Choose a supported event type'; end if;
  if p_starts_at<now()+interval '5 minutes' or p_ends_at<=p_starts_at or p_ends_at>p_starts_at+interval '24 hours' then raise exception using errcode='22023',message='Choose a valid event time between 5 minutes and 24 hours long'; end if;
  if char_length(coalesce(p_game,''))>48 or char_length(coalesce(p_time_zone,''))>64 or not exists(select 1 from pg_catalog.pg_timezone_names z where z.name=p_time_zone) then raise exception using errcode='22023',message='Choose a valid game and time zone'; end if;
  if p_capacity is not null and p_capacity not between 2 and 500 then raise exception using errcode='22023',message='Event capacity must be between 2 and 500'; end if;
  insert into public.apx_community_events(community_id,host_id,title,description,event_type,game,starts_at,ends_at,time_zone,capacity)
  values(p_community_id,caller,btrim(p_title),btrim(coalesce(p_description,'')),p_event_type,btrim(coalesce(p_game,'')),p_starts_at,p_ends_at,p_time_zone,p_capacity)
  returning id into event_id;
  insert into public.apx_community_event_rsvps(event_id,community_id,user_id,status) values(event_id,p_community_id,caller,'attending');
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id,details)
  values(p_community_id,caller,'event_created','event',event_id,jsonb_build_object('type',p_event_type,'starts_at',p_starts_at));
  return event_id;
end;
$function$;
revoke all on function public.apx_create_community_event(uuid,text,text,text,text,timestamptz,timestamptz,text,integer) from public,anon;
grant execute on function public.apx_create_community_event(uuid,text,text,text,text,timestamptz,timestamptz,text,integer) to authenticated;

create or replace function public.apx_rsvp_community_event(p_event_id uuid,p_attending boolean)
returns text language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); event_row public.apx_community_events%rowtype; current_count integer; next_status text; next_waitlisted uuid;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to respond to an event'; end if;
  select * into event_row from public.apx_community_events e where e.id=p_event_id and e.status='scheduled' and e.ends_at>now() for update;
  if not found or not public.apx_community_is_member(event_row.community_id) then raise exception using errcode='42501',message='This event is not available to your account'; end if;
  if public.apx_community_blocked(event_row.host_id) then raise exception using errcode='42501',message='You cannot RSVP to this event'; end if;
  if not p_attending then
    delete from public.apx_community_event_rsvps where event_id=p_event_id and user_id=caller;
    if event_row.capacity is not null then
      select r.user_id into next_waitlisted from public.apx_community_event_rsvps r
      where r.event_id=p_event_id and r.status='waitlist' order by r.created_at,r.user_id for update skip locked limit 1;
      if next_waitlisted is not null then update public.apx_community_event_rsvps set status='attending',updated_at=now() where event_id=p_event_id and user_id=next_waitlisted; end if;
    end if;
    return 'not_attending';
  end if;
  select count(*) into current_count from public.apx_community_event_rsvps r where r.event_id=p_event_id and r.status='attending' and r.user_id<>caller;
  next_status:=case when event_row.capacity is not null and current_count>=event_row.capacity then 'waitlist' else 'attending' end;
  insert into public.apx_community_event_rsvps(event_id,community_id,user_id,status) values(p_event_id,event_row.community_id,caller,next_status)
  on conflict(event_id,user_id) do update set status=excluded.status,updated_at=now();
  return next_status;
end;
$function$;
revoke all on function public.apx_rsvp_community_event(uuid,boolean) from public,anon;
grant execute on function public.apx_rsvp_community_event(uuid,boolean) to authenticated;

create or replace function public.apx_create_community_lfg(
  p_community_id uuid,p_title text,p_game text,p_platform text default '',p_region text default '',p_mode text default '',p_rank_range text default '',p_party_size integer default 5,p_mic_required boolean default false,p_playstyle text default '',p_language text default 'en',p_session_minutes integer default 120,p_party_mode text default 'open',p_description text default '',p_expires_hours integer default 12
)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); post_id uuid;
begin
  if caller is null or not public.apx_community_is_member(p_community_id) then raise exception using errcode='42501',message='Join the community before posting a session'; end if;
  if char_length(btrim(coalesce(p_title,''))) not between 3 and 100 or char_length(btrim(coalesce(p_game,''))) not between 2 and 48 then raise exception using errcode='22023',message='Add a session title and game'; end if;
  if p_party_size not between 2 and 10 or p_session_minutes not between 15 and 720 or p_expires_hours not between 1 and 24 then raise exception using errcode='22023',message='Party size, session length, or expiration is invalid'; end if;
  if char_length(coalesce(p_platform,''))>48 or char_length(coalesce(p_region,''))>80 or char_length(coalesce(p_mode,''))>80 or char_length(coalesce(p_rank_range,''))>80 or char_length(coalesce(p_playstyle,''))>80 or char_length(coalesce(p_description,''))>1000 then raise exception using errcode='22023',message='One or more session details are too long'; end if;
  if p_party_mode not in ('open','invite_only') then raise exception using errcode='22023',message='Choose an open or invite-only party'; end if;
  if (select count(*) from public.apx_community_lfg_posts p where p.creator_id=caller and p.status in ('open','full') and p.expires_at>now())>=2 then raise exception using errcode='54000',message='Close or finish an active session before creating another'; end if;
  insert into public.apx_community_lfg_posts(community_id,creator_id,title,game,platform,region,mode,rank_range,party_size,mic_required,playstyle,language,session_minutes,party_mode,description,expires_at)
  values(p_community_id,caller,btrim(p_title),btrim(p_game),btrim(coalesce(p_platform,'')),btrim(coalesce(p_region,'')),btrim(coalesce(p_mode,'')),btrim(coalesce(p_rank_range,'')),p_party_size,coalesce(p_mic_required,false),btrim(coalesce(p_playstyle,'')),lower(btrim(coalesce(p_language,'en'))),p_session_minutes,p_party_mode,btrim(coalesce(p_description,'')),now()+make_interval(hours=>p_expires_hours))
  returning id into post_id;
  insert into public.apx_community_lfg_participants(post_id,community_id,user_id,status) values(post_id,p_community_id,caller,'host');
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id,details)
  values(p_community_id,caller,'lfg_created','lfg',post_id,jsonb_build_object('game',btrim(p_game),'mode',p_party_mode));
  return post_id;
end;
$function$;
revoke all on function public.apx_create_community_lfg(uuid,text,text,text,text,text,text,integer,boolean,text,text,integer,text,text,integer) from public,anon;
grant execute on function public.apx_create_community_lfg(uuid,text,text,text,text,text,text,integer,boolean,text,text,integer,text,text,integer) to authenticated;

create or replace function public.apx_list_community_lfg(p_community_id uuid,p_limit integer default 20,p_offset integer default 0)
returns table(id uuid,community_id uuid,creator_id uuid,title text,game text,platform text,region text,mode text,rank_range text,party_size integer,mic_required boolean,playstyle text,language text,session_minutes integer,party_mode text,description text,status text,expires_at timestamptz,created_at timestamptz,participant_count bigint,viewer_status text)
language sql stable security definer set search_path = '' as $function$
  select p.id,p.community_id,p.creator_id,p.title,p.game,p.platform,p.region,p.mode,p.rank_range,p.party_size,p.mic_required,p.playstyle,p.language,p.session_minutes,p.party_mode,p.description,p.status,p.expires_at,p.created_at,
    (select count(*) from public.apx_community_lfg_participants m where m.post_id=p.id and m.status in ('host','joined')),
    (select mine.status from public.apx_community_lfg_participants mine where mine.post_id=p.id and mine.user_id=(select auth.uid()))
  from public.apx_community_lfg_posts p
  where p.community_id=p_community_id and p.status in ('open','full') and p.expires_at>now()
    and public.apx_community_is_member(p.community_id) and not public.apx_community_blocked(p.creator_id)
  order by p.created_at desc,p.id
  limit greatest(1,least(coalesce(p_limit,20),50)) offset greatest(0,coalesce(p_offset,0));
$function$;
revoke all on function public.apx_list_community_lfg(uuid,integer,integer) from public,anon;
grant execute on function public.apx_list_community_lfg(uuid,integer,integer) to authenticated;

create or replace function public.apx_join_community_lfg(p_post_id uuid)
returns text language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); post_row public.apx_community_lfg_posts%rowtype; active_count integer; next_status text;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to join a session'; end if;
  select * into post_row from public.apx_community_lfg_posts p where p.id=p_post_id and p.status in ('open','full') and p.expires_at>now() for update;
  if not found or not public.apx_community_is_member(post_row.community_id) then raise exception using errcode='42501',message='This session is not available to your account'; end if;
  if public.apx_community_blocked(post_row.creator_id) then raise exception using errcode='42501',message='You cannot join this session'; end if;
  if caller=post_row.creator_id then return 'host'; end if;
  if exists(select 1 from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.user_id=caller and m.status in ('joined','host')) then return 'joined'; end if;
  if post_row.party_mode='invite_only' then next_status:='requested';
  else
    select count(*) into active_count from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.status in ('host','joined');
    next_status:=case when active_count>=post_row.party_size then 'waitlist' else 'joined' end;
  end if;
  insert into public.apx_community_lfg_participants(post_id,community_id,user_id,status) values(p_post_id,post_row.community_id,caller,next_status)
  on conflict(post_id,user_id) do update set status=excluded.status,updated_at=now();
  if next_status='joined' then
    select count(*) into active_count from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.status in ('host','joined');
    update public.apx_community_lfg_posts set status=case when active_count>=party_size then 'full' else 'open' end,updated_at=now() where id=p_post_id;
  end if;
  return next_status;
end;
$function$;
revoke all on function public.apx_join_community_lfg(uuid) from public,anon;
grant execute on function public.apx_join_community_lfg(uuid) to authenticated;

create or replace function public.apx_decide_community_lfg_request(p_post_id uuid,p_user_id uuid,p_approved boolean)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); post_row public.apx_community_lfg_posts%rowtype; participant public.apx_community_lfg_participants%rowtype; active_count integer;
begin
  select * into post_row from public.apx_community_lfg_posts p where p.id=p_post_id for update;
  if not found or (post_row.creator_id<>caller and not public.apx_community_can_manage(post_row.community_id)) then raise exception using errcode='42501',message='Only the party host or community staff can review requests'; end if;
  select * into participant from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.user_id=p_user_id for update;
  if not found or participant.status<>'requested' then raise exception using errcode='55000',message='This player has no pending request'; end if;
  if p_approved then
    if public.apx_community_blocked(p_user_id) then raise exception using errcode='42501',message='This player cannot be approved'; end if;
    select count(*) into active_count from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.status in ('host','joined');
    if active_count>=post_row.party_size then raise exception using errcode='54000',message='The party is full'; end if;
    update public.apx_community_lfg_participants set status='joined',updated_at=now() where post_id=p_post_id and user_id=p_user_id;
    update public.apx_community_lfg_posts set status=case when active_count+1>=party_size then 'full' else 'open' end,updated_at=now() where id=p_post_id;
  else update public.apx_community_lfg_participants set status='declined',updated_at=now() where post_id=p_post_id and user_id=p_user_id;
  end if;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type,resource_id,details)
  values(post_row.community_id,caller,case when p_approved then 'lfg_request_approved' else 'lfg_request_declined' end,p_user_id,'lfg',p_post_id,'{}'::jsonb);
end;
$function$;
revoke all on function public.apx_decide_community_lfg_request(uuid,uuid,boolean) from public,anon;
grant execute on function public.apx_decide_community_lfg_request(uuid,uuid,boolean) to authenticated;

create or replace function public.apx_close_community_lfg(p_post_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); post_row public.apx_community_lfg_posts%rowtype;
begin
  select * into post_row from public.apx_community_lfg_posts p where p.id=p_post_id for update;
  if not found or (post_row.creator_id<>caller and not public.apx_community_can_manage(post_row.community_id)) then raise exception using errcode='42501',message='Only the session creator or community staff can close this session'; end if;
  update public.apx_community_lfg_posts set status='closed',updated_at=now() where id=p_post_id and status<>'closed';
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id)
  values(post_row.community_id,caller,'lfg_closed','lfg',p_post_id);
end;
$function$;
revoke all on function public.apx_close_community_lfg(uuid) from public,anon;
grant execute on function public.apx_close_community_lfg(uuid) to authenticated;

create or replace function public.apx_leave_community_lfg(p_post_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); post_row public.apx_community_lfg_posts%rowtype; next_waitlisted uuid; active_count integer;
begin
  select * into post_row from public.apx_community_lfg_posts p where p.id=p_post_id for update;
  if not found then return; end if;
  if caller=post_row.creator_id then raise exception using errcode='42501',message='The session host should close the listing instead'; end if;
  delete from public.apx_community_lfg_participants where post_id=p_post_id and user_id=caller and status in ('joined','requested','waitlist');
  select count(*) into active_count from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.status in ('host','joined');
  if post_row.status='full' and post_row.expires_at>now() then
    select m.user_id into next_waitlisted from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.status='waitlist' order by m.created_at,m.user_id for update skip locked limit 1;
    if next_waitlisted is not null then
      update public.apx_community_lfg_participants set status='joined',updated_at=now() where post_id=p_post_id and user_id=next_waitlisted;
    end if;
    select count(*) into active_count from public.apx_community_lfg_participants m where m.post_id=p_post_id and m.status in ('host','joined');
    update public.apx_community_lfg_posts set status=case when active_count>=party_size then 'full' else 'open' end,updated_at=now() where id=p_post_id;
  end if;
end;
$function$;
revoke all on function public.apx_leave_community_lfg(uuid) from public,anon;
grant execute on function public.apx_leave_community_lfg(uuid) to authenticated;

alter table public.apx_community_reports add column if not exists resource_type text not null default 'message';
alter table public.apx_community_reports add column if not exists resource_id uuid;
alter table public.apx_community_reports add constraint apx_community_report_resource_type check (resource_type in ('message','lfg','community'));

create or replace function public.apx_report_community_lfg(p_post_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); post_row public.apx_community_lfg_posts%rowtype; report_id uuid;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to report this session'; end if;
  select * into post_row from public.apx_community_lfg_posts p where p.id=p_post_id and p.expires_at>now() and p.status in ('open','full');
  if not found or not public.apx_community_is_member(post_row.community_id) then raise exception using errcode='42501',message='This session is not available to report'; end if;
  if post_row.creator_id=caller then raise exception using errcode='22023',message='You cannot report your own session'; end if;
  insert into public.apx_community_reports(community_id,reporter_id,target_user_id,reason,resource_type,resource_id)
  values(post_row.community_id,caller,post_row.creator_id,btrim(p_reason),'lfg',post_row.id) returning id into report_id;
  return report_id;
end;
$function$;
revoke all on function public.apx_report_community_lfg(uuid,text) from public,anon;
grant execute on function public.apx_report_community_lfg(uuid,text) to authenticated;

update public.apx_roadmap_features
set description='The first foundation covers real creation, discovery, visibility, membership, templates, invites, channels, and role-checked conversation. Native community events with RSVPs and structured in-community LFG are now being built. Onboarding, LFF, community voice, forums, richer moderation, and ecosystem integrations remain upcoming.',updated_at=now()
where slug='apx-communities' and is_published and archived_at is null;
update public.apx_roadmap_tasks t set status='in_progress',completed_at=null,description='Create time-zone-aware community events with capacity, host controls, member RSVPs, and real scheduled event data.'
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Add community events, calendars, RSVP, and reminders';
update public.apx_roadmap_tasks t set status='in_progress',completed_at=null,description='Create expiring, structured community sessions with party size, game, platform, rank, voice preference, join, request, and close flows.'
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Build structured LFG and opt-in player discovery';
update public.apx_roadmap_tasks t set title='Build structured in-community LFG'
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Build structured LFG and opt-in player discovery';
insert into public.apx_roadmap_tasks(feature_id,title,description,status,display_order,is_public)
select f.id,'Build opt-in Looking for Friends discovery','Player-controlled game, playstyle, platform, region, language, schedule, and communication preferences with block-aware results.','not_started',6,true
from public.apx_roadmap_features f where f.slug='apx-communities'
and not exists(select 1 from public.apx_roadmap_tasks t where t.feature_id=f.id and t.title='Build opt-in Looking for Friends discovery');
update public.apx_roadmap_tasks t set display_order=8
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Add community voice spaces using APX voice infrastructure';
update public.apx_roadmap_tasks t set display_order=9
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Expand forums, content search, and public discovery';
update public.apx_roadmap_tasks t set display_order=10
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Connect Teams, APX Intel, Performance, and verified progression';

commit;
