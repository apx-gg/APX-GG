begin;

alter table public.apx_team_applications drop constraint if exists apx_team_applications_desired_role_valid;
alter table public.apx_team_applications add constraint apx_team_applications_desired_role_valid check (desired_role in ('analyst','player','substitute','trialist'));
revoke update on public.apx_team_applications from authenticated;

-- Keep team profile and recruitment events in the private, member-visible feed.
create or replace function public.apx_log_team_expansion_activity()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare target_team uuid; target_actor uuid:=auth.uid(); action_name text; details_json jsonb:='{}'::jsonb;
begin
  if tg_table_name='apx_teams' then
    target_team:=new.id;
    if new.avatar_path is distinct from old.avatar_path or new.banner_path is distinct from old.banner_path
      or new.accent_color is distinct from old.accent_color or new.secondary_accent_color is distinct from old.secondary_accent_color
      or new.name is distinct from old.name or new.tag is distinct from old.tag or new.description is distinct from old.description
      or new.organization_name is distinct from old.organization_name or new.primary_game is distinct from old.primary_game
      or new.region is distinct from old.region or new.visibility is distinct from old.visibility
      or new.roster_visibility is distinct from old.roster_visibility then
      action_name:='team_profile_updated';
    elsif new.recruitment_status is distinct from old.recruitment_status
      or new.recruitment_positions is distinct from old.recruitment_positions or new.recruitment_modes is distinct from old.recruitment_modes
      or new.recruitment_min_rank is distinct from old.recruitment_min_rank
      or new.recruitment_min_experience is distinct from old.recruitment_min_experience
      or new.recruitment_description is distinct from old.recruitment_description
      or new.application_questions is distinct from old.application_questions then
      action_name:='recruitment_settings_updated';
    else return new; end if;
  else
    target_team:=coalesce(new.team_id,old.team_id);
    if new.roster_status is distinct from old.roster_status then action_name:='member_status_changed'; details_json:=jsonb_build_object('status',new.roster_status);
    else return new; end if;
  end if;
  insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id,details)
  values(target_team,target_actor,action_name,case when tg_table_name='apx_teams' then 'team' else 'member' end,case when tg_table_name='apx_teams' then target_team else coalesce(new.user_id,old.user_id) end,details_json);
  return coalesce(new,old);
end;
$function$;

-- Application acceptance always creates an invitation; it never grants membership directly.
create or replace function public.apx_review_team_application(p_application_id uuid,p_status text,p_reviewer_note text default '')
returns uuid language plpgsql security definer set search_path=''
as $function$
declare application public.apx_team_applications%rowtype; caller uuid:=auth.uid(); invite_id uuid;
begin
  if caller is null then raise exception using errcode='42501',message='Sign in to review this application'; end if;
  if p_status not in ('review','accepted','rejected') then raise exception using errcode='22023',message='Choose review, accepted, or rejected'; end if;
  if char_length(coalesce(p_reviewer_note,''))>2000 then raise exception using errcode='22023',message='Reviewer note is too long'; end if;
  select * into application from public.apx_team_applications where id=p_application_id for update;
  if not found or not public.apx_team_can_manage(application.team_id) then raise exception using errcode='42501',message='You cannot review this application'; end if;
  if application.status not in ('pending','review') then raise exception using errcode='22023',message='This application has already been decided'; end if;
  if p_status='accepted' then
    if exists(select 1 from public.apx_team_members where team_id=application.team_id and user_id=application.applicant_id) then
      raise exception using errcode='23505',message='This player already belongs to the team';
    end if;
    if exists(select 1 from public.apx_team_invitations where team_id=application.team_id and invitee_id=application.applicant_id and accepted_at is null and revoked_at is null and expires_at>now()) then
      raise exception using errcode='23505',message='This player already has a pending team invitation';
    end if;
    insert into public.apx_team_invitations(team_id,invitee_id,invited_by,role)
    values(application.team_id,application.applicant_id,caller,case when application.desired_role in ('analyst','player','substitute','trialist') then application.desired_role else 'player' end)
    returning id into invite_id;
  end if;
  update public.apx_team_applications set status=p_status,reviewer_id=caller,reviewer_note=coalesce(p_reviewer_note,''),updated_at=now() where id=p_application_id;
  return invite_id;
end;
$function$;
revoke all on function public.apx_review_team_application(uuid,text,text) from public,anon;
grant execute on function public.apx_review_team_application(uuid,text,text) to authenticated;

create or replace function public.apx_set_profile_team_badge(p_team_id uuid)
returns void language plpgsql security definer set search_path=''
as $function$
begin
  if auth.uid() is null then raise exception using errcode='42501',message='Sign in to equip a team badge'; end if;
  if p_team_id is not null and not exists (
    select 1 from public.apx_team_members m join public.apx_teams t on t.id=m.team_id
    where m.team_id=p_team_id and m.user_id=auth.uid() and t.visibility='public' and t.roster_visibility='public'
  ) then raise exception using errcode='42501',message='You can only equip a badge from a public team you belong to'; end if;
  update public.profiles set team_badge_team_id=p_team_id where id=auth.uid();
end;
$function$;
revoke all on function public.apx_set_profile_team_badge(uuid) from public,anon;
grant execute on function public.apx_set_profile_team_badge(uuid) to authenticated;

drop policy if exists "Players apply to public recruiting teams" on public.apx_team_applications;
create policy "Players apply to public recruiting teams" on public.apx_team_applications for insert to authenticated
  with check (
    applicant_id=(select auth.uid())
    and exists(select 1 from public.apx_teams t where t.id=team_id and t.visibility='public' and t.recruitment_status<>'closed')
    and not exists(select 1 from public.apx_team_members m where m.team_id=team_id and m.user_id=(select auth.uid()))
    and not exists(select 1 from public.apx_team_invitations i where i.team_id=team_id and i.invitee_id=(select auth.uid()) and i.accepted_at is null and i.revoked_at is null and i.expires_at>now())
  );

create or replace function public.apx_notify_team_role_change()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
  if new.role is distinct from old.role then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    values(new.user_id,auth.uid(),'team_role_changed',gen_random_uuid())
    on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
drop trigger if exists apx_team_role_change_notify on public.apx_team_members;
create trigger apx_team_role_change_notify after update of role on public.apx_team_members
for each row execute function public.apx_notify_team_role_change();

-- Public roster displays a badge only when the player equipped this public team.
create or replace view public.apx_public_team_roster with (security_barrier=true) as
select m.team_id,m.user_id,m.role,m.roster_group,m.game_role,m.nickname,m.joined_at,
       p.username,p.display_name,p.avatar_url,(p.team_badge_team_id=m.team_id) as has_team_badge
from public.apx_team_members m
join public.apx_teams t on t.id=m.team_id
join public.profiles p on p.id=m.user_id
where t.visibility='public' and t.roster_visibility='public' and m.roster_status='active' and m.role<>'trialist';
revoke all on public.apx_public_team_roster from public,authenticated,anon;
grant select on public.apx_public_team_roster to anon,authenticated;

create or replace function public.apx_notify_team_application()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
  if tg_op='INSERT' then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    select m.user_id,new.applicant_id,'team_application_received',new.id from public.apx_team_members m
    where m.team_id=new.team_id and m.role in ('owner','coach')
    on conflict(recipient_id,kind,event_id) do nothing;
  elsif new.status in ('accepted','rejected') and new.status is distinct from old.status then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    values(new.applicant_id,new.reviewer_id,'team_application_decision',new.id)
    on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;

commit;
