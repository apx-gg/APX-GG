begin;

create table public.apx_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 48),
  tag text not null unique check (tag = upper(tag) and tag ~ '^[A-Z0-9]{2,6}$'),
  description text not null default '' check (char_length(description) <= 500),
  primary_game text not null default 'siege',
  region text not null default 'North America',
  time_zone text not null default 'UTC',
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  recruitment_status text not null default 'closed' check (recruitment_status in ('closed', 'open', 'looking_for_players', 'looking_for_staff')),
  accent_color text not null default '#e11d48' check (accent_color in ('#e11d48', '#f97316', '#f59e0b', '#22c55e', '#06b6d4')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index apx_teams_created_by on public.apx_teams(created_by);

create table public.apx_team_members (
  team_id uuid not null references public.apx_teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'player' check (role in ('owner', 'coach', 'analyst', 'player', 'substitute', 'trialist')),
  roster_group text not null default 'main' check (roster_group in ('main', 'substitute', 'trialist', 'staff')),
  game_role text not null default '',
  nickname text not null default '',
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index apx_team_members_user on public.apx_team_members(user_id, joined_at desc);

create table public.apx_team_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.apx_teams(id) on delete cascade,
  invitee_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete restrict,
  role text not null default 'player' check (role in ('coach', 'analyst', 'player', 'substitute', 'trialist')),
  token uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint apx_team_invitations_expiry check (expires_at > created_at)
);
create index apx_team_invitations_invitee on public.apx_team_invitations(invitee_id, created_at desc);
create unique index apx_team_invitation_one_pending on public.apx_team_invitations(team_id, invitee_id) where accepted_at is null and revoked_at is null;

create table public.apx_team_channels (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.apx_teams(id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9-]{2,32}$'),
  description text not null default '',
  staff_only boolean not null default false,
  archived_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (team_id, name)
);
create index apx_team_channels_team on public.apx_team_channels(team_id, created_at);

create table public.apx_team_messages (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.apx_teams(id) on delete cascade,
  channel_id uuid not null references public.apx_team_channels(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint apx_team_message_channel_team unique (id, team_id)
);
create index apx_team_messages_channel on public.apx_team_messages(channel_id, created_at desc);

create table public.apx_team_scrims (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.apx_teams(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 100),
  opponent text not null default '',
  game text not null default 'siege',
  starts_at timestamptz not null,
  time_zone text not null default 'UTC',
  maps text[] not null default '{}',
  notes text not null default '' check (char_length(notes) <= 4000),
  status text not null default 'scheduled' check (status in ('scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled')),
  result text not null default '',
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index apx_team_scrims_team_date on public.apx_team_scrims(team_id, starts_at);

create table public.apx_team_strategies (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.apx_teams(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 100),
  game text not null default 'siege',
  map_name text not null default '',
  site text not null default '',
  description text not null default '' check (char_length(description) <= 2000),
  content jsonb not null default '{"version":1,"objects":[]}'::jsonb,
  archived_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  updated_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index apx_team_strategies_team on public.apx_team_strategies(team_id, updated_at desc);

create table public.apx_team_activity (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.apx_teams(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  resource_type text not null default '',
  resource_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index apx_team_activity_team on public.apx_team_activity(team_id, created_at desc);

create table public.apx_team_plan_config (
  team_id uuid primary key references public.apx_teams(id) on delete cascade,
  plan_code text not null default 'starter' check (plan_code in ('starter', 'team_10', 'team_15', 'team_20', 'team_25')),
  member_capacity integer not null default 10 check (member_capacity in (10, 15, 20, 25)),
  updated_at timestamptz not null default now()
);

create function public.apx_team_role(p_team_id uuid)
returns text language sql stable security definer set search_path = ''
as $$ select m.role from public.apx_team_members m where m.team_id = p_team_id and m.user_id = (select auth.uid()) $$;
revoke all on function public.apx_team_role(uuid) from public, anon;
grant execute on function public.apx_team_role(uuid) to authenticated;

create function public.apx_team_is_member(p_team_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.apx_team_members m where m.team_id=p_team_id and m.user_id=(select auth.uid())) $$;
revoke all on function public.apx_team_is_member(uuid) from public, anon;
grant execute on function public.apx_team_is_member(uuid) to authenticated;

create function public.apx_team_is_staff(p_team_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.apx_team_role(p_team_id) in ('owner','coach','analyst'), false) $$;
revoke all on function public.apx_team_is_staff(uuid) from public, anon;
grant execute on function public.apx_team_is_staff(uuid) to authenticated;

create function public.apx_team_can_manage(p_team_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(public.apx_team_role(p_team_id) in ('owner','coach'), false) $$;
revoke all on function public.apx_team_can_manage(uuid) from public, anon;
grant execute on function public.apx_team_can_manage(uuid) to authenticated;

create function public.apx_create_team(p_name text, p_tag text, p_game text, p_region text, p_time_zone text, p_description text default '')
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid := auth.uid(); new_team uuid; normalized_tag text := upper(btrim(p_tag));
begin
  if caller is null then raise exception using errcode='28000', message='Sign in to create a team'; end if;
  if normalized_tag !~ '^[A-Z0-9]{2,6}$' then raise exception using errcode='22023', message='Team tag must be 2–6 letters or numbers'; end if;
  if char_length(btrim(p_name)) not between 2 and 48 then raise exception using errcode='22023', message='Team name must be 2–48 characters'; end if;
  insert into public.apx_teams(name,tag,primary_game,region,time_zone,description,created_by)
  values (btrim(p_name),normalized_tag,p_game,p_region,p_time_zone,coalesce(p_description,''),caller) returning id into new_team;
  insert into public.apx_team_members(team_id,user_id,role,roster_group) values(new_team,caller,'owner','staff');
  insert into public.apx_team_plan_config(team_id) values(new_team);
  insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id) values(new_team,caller,'team_created','team',new_team);
  insert into public.apx_team_channels(team_id,name,description,created_by) values
    (new_team,'general','The team’s main channel',caller),
    (new_team,'announcements','Updates for the full roster',caller),
    (new_team,'strategy','Competitive discussion',caller);
  return new_team;
end; $function$;
revoke all on function public.apx_create_team(text,text,text,text,text,text) from public, anon;
grant execute on function public.apx_create_team(text,text,text,text,text,text) to authenticated;

create function public.apx_invite_team_member(p_team_id uuid, p_username text, p_role text default 'player')
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid := auth.uid(); target uuid; invite_id uuid; capacity integer; current_count integer;
begin
 if caller is null or not public.apx_team_can_manage(p_team_id) then raise exception using errcode='42501', message='Only team owners and coaches can invite members'; end if;
 if p_role not in ('coach','analyst','player','substitute','trialist') then raise exception using errcode='22023', message='Invalid team role'; end if;
 select p.id into target from public.profiles p where p.username=lower(btrim(p_username));
 if target is null then raise exception using errcode='P0002', message='APX player not found'; end if;
 if exists(select 1 from public.apx_team_members m where m.team_id=p_team_id and m.user_id=target) then raise exception using errcode='23505', message='Player is already on this team'; end if;
 select c.member_capacity into capacity from public.apx_team_plan_config c where c.team_id=p_team_id;
 select count(*) into current_count from public.apx_team_members m where m.team_id=p_team_id;
 if current_count >= coalesce(capacity,10) then raise exception using errcode='23514', message='Team roster is at capacity'; end if;
 update public.apx_team_invitations set revoked_at=now() where team_id=p_team_id and invitee_id=target and accepted_at is null and revoked_at is null;
 insert into public.apx_team_invitations(team_id,invitee_id,invited_by,role) values(p_team_id,target,caller,p_role) returning id into invite_id;
 insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id) values(p_team_id,caller,'invitation_sent','invitation',invite_id);
 return invite_id;
end; $function$;
revoke all on function public.apx_invite_team_member(uuid,text,text) from public, anon;
grant execute on function public.apx_invite_team_member(uuid,text,text) to authenticated;

create function public.apx_accept_team_invitation(p_token uuid)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid := auth.uid(); invite public.apx_team_invitations%rowtype; capacity integer; current_count integer;
begin
 if caller is null then raise exception using errcode='28000', message='Sign in to accept a team invitation'; end if;
 select * into invite from public.apx_team_invitations i where i.token=p_token and i.invitee_id=caller and i.accepted_at is null and i.revoked_at is null and i.expires_at>now() for update;
 if not found then raise exception using errcode='42501', message='This invitation is invalid, expired, or revoked'; end if;
 select c.member_capacity into capacity from public.apx_team_plan_config c where c.team_id=invite.team_id;
 select count(*) into current_count from public.apx_team_members m where m.team_id=invite.team_id;
 if current_count >= coalesce(capacity,10) then raise exception using errcode='23514', message='This team has reached its roster capacity'; end if;
 insert into public.apx_team_members(team_id,user_id,role,roster_group) values(invite.team_id,caller,invite.role,case when invite.role='trialist' then 'trialist' when invite.role='substitute' then 'substitute' when invite.role in ('coach','analyst') then 'staff' else 'main' end);
 update public.apx_team_invitations set accepted_at=now() where id=invite.id;
 insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id) values(invite.team_id,caller,'member_joined','member',caller);
 return invite.team_id;
end; $function$;
revoke all on function public.apx_accept_team_invitation(uuid) from public, anon;
grant execute on function public.apx_accept_team_invitation(uuid) to authenticated;

create function public.apx_update_team_member_role(p_team_id uuid,p_user_id uuid,p_role text,p_roster_group text default null)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); old_role text;
begin
 if caller is null or public.apx_team_role(p_team_id)<>'owner' then raise exception using errcode='42501', message='Only the owner can change team roles'; end if;
 if p_role not in ('coach','analyst','player','substitute','trialist') then raise exception using errcode='22023', message='Invalid team role'; end if;
 select m.role into old_role from public.apx_team_members m where m.team_id=p_team_id and m.user_id=p_user_id for update;
 if old_role is null or old_role='owner' then raise exception using errcode='42501', message='This member cannot be changed'; end if;
 update public.apx_team_members set role=p_role, roster_group=coalesce(p_roster_group,case when p_role='trialist' then 'trialist' when p_role='substitute' then 'substitute' when p_role in ('coach','analyst') then 'staff' else 'main' end) where team_id=p_team_id and user_id=p_user_id;
 insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id,details) values(p_team_id,caller,'member_role_changed','member',p_user_id,jsonb_build_object('role',p_role));
end; $function$;
revoke all on function public.apx_update_team_member_role(uuid,uuid,text,text) from public, anon;
grant execute on function public.apx_update_team_member_role(uuid,uuid,text,text) to authenticated;

create function public.apx_remove_team_member(p_team_id uuid,p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); target_role text;
begin
 select m.role into target_role from public.apx_team_members m where m.team_id=p_team_id and m.user_id=p_user_id;
 if target_role='owner' then raise exception using errcode='42501', message='Transfer ownership before removing the owner'; end if;
 if caller is distinct from p_user_id and public.apx_team_role(p_team_id)<>'owner' then raise exception using errcode='42501', message='Only the owner can remove another member'; end if;
 if caller is null then raise exception using errcode='28000', message='Sign in required'; end if;
 delete from public.apx_team_members where team_id=p_team_id and user_id=p_user_id;
 if not found then raise exception using errcode='P0002', message='Team member not found'; end if;
 insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id) values(p_team_id,caller,case when caller=p_user_id then 'member_left' else 'member_removed' end,'member',p_user_id);
end; $function$;
revoke all on function public.apx_remove_team_member(uuid,uuid) from public, anon;
grant execute on function public.apx_remove_team_member(uuid,uuid) to authenticated;

create function public.apx_decline_team_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
begin
 update public.apx_team_invitations set revoked_at=now()
 where id=p_invitation_id and invitee_id=auth.uid() and accepted_at is null and revoked_at is null and expires_at>now();
 if not found then raise exception using errcode='42501', message='Invitation unavailable'; end if;
end; $function$;
revoke all on function public.apx_decline_team_invitation(uuid) from public, anon;
grant execute on function public.apx_decline_team_invitation(uuid) to authenticated;

create function public.apx_transfer_team_ownership(p_team_id uuid,p_new_owner_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid();
begin
 if caller is null or public.apx_team_role(p_team_id)<>'owner' then raise exception using errcode='42501', message='Only the current owner can transfer ownership'; end if;
 if p_new_owner_id=caller or not exists(select 1 from public.apx_team_members m where m.team_id=p_team_id and m.user_id=p_new_owner_id and m.role<>'trialist') then raise exception using errcode='22023', message='Choose an eligible team member'; end if;
 update public.apx_team_members set role='coach',roster_group='staff' where team_id=p_team_id and user_id=caller;
 update public.apx_team_members set role='owner',roster_group='staff' where team_id=p_team_id and user_id=p_new_owner_id;
 update public.apx_teams set created_by=p_new_owner_id,updated_at=now() where id=p_team_id;
 insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id) values(p_team_id,caller,'ownership_transferred','member',p_new_owner_id);
end; $function$;
revoke all on function public.apx_transfer_team_ownership(uuid,uuid) from public, anon;
grant execute on function public.apx_transfer_team_ownership(uuid,uuid) to authenticated;

create function public.apx_leave_team(p_team_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid();
begin
 if caller is null then raise exception using errcode='28000', message='Sign in required'; end if;
 if public.apx_team_role(p_team_id)='owner' then raise exception using errcode='42501', message='Transfer ownership before leaving this team'; end if;
 delete from public.apx_team_members where team_id=p_team_id and user_id=caller;
 if not found then raise exception using errcode='P0002', message='Team membership not found'; end if;
 insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id) values(p_team_id,caller,'member_left','member',caller);
end; $function$;
revoke all on function public.apx_leave_team(uuid) from public, anon;
grant execute on function public.apx_leave_team(uuid) to authenticated;

create function public.apx_delete_team(p_team_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
begin
 if auth.uid() is null or public.apx_team_role(p_team_id)<>'owner' then raise exception using errcode='42501', message='Only the team owner can delete this team'; end if;
 delete from public.apx_teams where id=p_team_id;
end; $function$;
revoke all on function public.apx_delete_team(uuid) from public, anon;
grant execute on function public.apx_delete_team(uuid) to authenticated;

create function public.apx_notify_team_invitation()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
 insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
 values(new.invitee_id,new.invited_by,'team_invitation',new.id)
 on conflict(recipient_id,kind,event_id) do nothing;
 return new;
end; $function$;
create trigger apx_team_invitation_notify after insert on public.apx_team_invitations for each row execute function public.apx_notify_team_invitation();

create function public.apx_log_team_workspace_activity()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare target_team uuid; target_id uuid; action_name text;
begin
 target_team:=coalesce(new.team_id,old.team_id);
 target_id:=coalesce(new.id,old.id);
 action_name:=tg_table_name||'_'||lower(tg_op);
 insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id)
 values(target_team,auth.uid(),action_name,replace(tg_table_name,'apx_team_',''),target_id);
 return coalesce(new,old);
end; $function$;
create trigger apx_team_channel_activity after insert or update or delete on public.apx_team_channels for each row execute function public.apx_log_team_workspace_activity();
create trigger apx_team_scrim_activity after insert or update or delete on public.apx_team_scrims for each row execute function public.apx_log_team_workspace_activity();
create trigger apx_team_strategy_activity after insert or update or delete on public.apx_team_strategies for each row execute function public.apx_log_team_workspace_activity();

create function public.apx_touch_team_message()
returns trigger language plpgsql set search_path = '' as $function$
begin
 if not exists(select 1 from public.apx_team_channels c where c.id=new.channel_id and c.team_id=new.team_id and c.archived_at is null and (not c.staff_only or public.apx_team_is_staff(c.team_id))) then raise exception using errcode='42501', message='Channel access denied'; end if;
 return new;
end; $function$;
create trigger apx_team_message_access before insert on public.apx_team_messages for each row execute function public.apx_touch_team_message();

-- Enable RLS and grant only the operations covered by the policies below.
do $block$
declare t text;
begin
 foreach t in array array['apx_teams','apx_team_members','apx_team_invitations','apx_team_channels','apx_team_messages','apx_team_scrims','apx_team_strategies','apx_team_activity','apx_team_plan_config'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public, anon, authenticated',t);
  execute format('grant select, insert, update, delete on table public.%I to authenticated',t);
 end loop;
end $block$;

revoke insert, update, delete on public.apx_team_members, public.apx_team_invitations, public.apx_team_activity from authenticated;
grant update on public.apx_team_invitations to authenticated;
grant select on public.apx_teams, public.apx_team_members, public.apx_team_channels, public.apx_team_messages, public.apx_team_scrims, public.apx_team_strategies, public.apx_team_activity, public.apx_team_plan_config, public.apx_team_invitations to authenticated;

create policy "Recruitable public teams can be discovered" on public.apx_teams for select to authenticated using (visibility='public' and recruitment_status<>'closed');
create policy "Members view their team" on public.apx_teams for select to authenticated using (public.apx_team_is_member(id));
create policy "Owners manage team settings" on public.apx_teams for update to authenticated using (public.apx_team_role(id)='owner') with check (public.apx_team_role(id)='owner');
create policy "Members view roster" on public.apx_team_members for select to authenticated using (public.apx_team_is_member(team_id));
create policy "Owners manage roster details" on public.apx_team_members for update to authenticated using (public.apx_team_role(team_id)='owner') with check (public.apx_team_role(team_id)='owner');
create policy "Managers view team invitations" on public.apx_team_invitations for select to authenticated using (invitee_id=(select auth.uid()) or public.apx_team_can_manage(team_id));
create policy "Managers revoke invitations" on public.apx_team_invitations for update to authenticated using (public.apx_team_can_manage(team_id)) with check (public.apx_team_can_manage(team_id));
create policy "Members view permitted channels" on public.apx_team_channels for select to authenticated using (public.apx_team_is_member(team_id) and (not staff_only or public.apx_team_is_staff(team_id)));
create policy "Managers create channels" on public.apx_team_channels for insert to authenticated with check (public.apx_team_can_manage(team_id) and created_by=(select auth.uid()));
create policy "Managers update channels" on public.apx_team_channels for update to authenticated using (public.apx_team_can_manage(team_id)) with check (public.apx_team_can_manage(team_id));
create policy "Members read permitted messages" on public.apx_team_messages for select to authenticated using (exists(select 1 from public.apx_team_channels c where c.id=channel_id and c.team_id=apx_team_messages.team_id and c.archived_at is null and public.apx_team_is_member(c.team_id) and (not c.staff_only or public.apx_team_is_staff(c.team_id))));
create policy "Members send permitted messages" on public.apx_team_messages for insert to authenticated with check (author_id=(select auth.uid()) and exists(select 1 from public.apx_team_channels c where c.id=channel_id and c.team_id=apx_team_messages.team_id and c.archived_at is null and public.apx_team_is_member(c.team_id) and (not c.staff_only or public.apx_team_is_staff(c.team_id))));
create policy "Authors edit team messages" on public.apx_team_messages for update to authenticated using (author_id=(select auth.uid()) and exists(select 1 from public.apx_team_members m where m.team_id=apx_team_messages.team_id and m.user_id=(select auth.uid()))) with check (author_id=(select auth.uid()));
create policy "Managers create scrims" on public.apx_team_scrims for insert to authenticated with check (public.apx_team_can_manage(team_id) and created_by=(select auth.uid()));
create policy "Managers update scrims" on public.apx_team_scrims for update to authenticated using (public.apx_team_can_manage(team_id)) with check (public.apx_team_can_manage(team_id));
create policy "Managers delete scrims" on public.apx_team_scrims for delete to authenticated using (public.apx_team_can_manage(team_id));
create policy "Members read scrims" on public.apx_team_scrims for select to authenticated using (public.apx_team_is_member(team_id));
create policy "Members read strategies" on public.apx_team_strategies for select to authenticated using (public.apx_team_is_member(team_id) and (public.apx_team_role(team_id)<>'trialist'));
create policy "Staff create strategies" on public.apx_team_strategies for insert to authenticated with check (public.apx_team_is_staff(team_id) and created_by=(select auth.uid()));
create policy "Staff update strategies" on public.apx_team_strategies for update to authenticated using (public.apx_team_is_staff(team_id)) with check (public.apx_team_is_staff(team_id));
create policy "Staff delete strategies" on public.apx_team_strategies for delete to authenticated using (public.apx_team_is_staff(team_id));
create policy "Staff view team activity" on public.apx_team_activity for select to authenticated using (public.apx_team_is_staff(team_id));
create policy "Owners view plan capacity" on public.apx_team_plan_config for select to authenticated using (public.apx_team_is_member(team_id));

create policy "Team members read private team assets" on storage.objects for select to authenticated using (bucket_id='apx-team-assets' and public.apx_team_is_member(((storage.foldername(name))[1])::uuid));
create policy "Team staff manage private team assets" on storage.objects for all to authenticated using (bucket_id='apx-team-assets' and public.apx_team_is_staff(((storage.foldername(name))[1])::uuid)) with check (bucket_id='apx-team-assets' and public.apx_team_can_manage(((storage.foldername(name))[1])::uuid) and owner_id=(select auth.uid())::text);
alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (kind in ('friend_request_received','friend_request_accepted','message','community','feedback_received','feedback_status_changed','feedback_reply','suggestion_status_changed','suggestion_shipped','release_published','developer_bug_report','developer_critical_bug','developer_suggestion','developer_feedback_reply','team_invitation'));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('apx-team-assets','apx-team-assets',false,536870912,array['image/png','image/jpeg','image/webp','application/pdf','text/plain','application/zip','video/mp4','video/webm']) on conflict(id) do update set public=false,file_size_limit=536870912,allowed_mime_types=excluded.allowed_mime_types;

commit;
