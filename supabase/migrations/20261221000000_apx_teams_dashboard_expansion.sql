begin;

-- Team identity and recruiting configuration.
alter table public.apx_teams
  add column if not exists banner_path text,
  add column if not exists secondary_accent_color text not null default '#f5f5f5',
  add column if not exists organization_name text not null default '',
  add column if not exists roster_visibility text not null default 'members',
  add column if not exists recruitment_positions text[] not null default '{}',
  add column if not exists recruitment_modes text[] not null default '{}',
  add column if not exists recruitment_min_rank text not null default '',
  add column if not exists recruitment_min_experience text not null default '',
  add column if not exists recruitment_description text not null default '',
  add column if not exists application_questions jsonb not null default '[]'::jsonb;
alter table public.apx_teams drop constraint if exists apx_teams_secondary_color_valid;
alter table public.apx_teams add constraint apx_teams_secondary_color_valid check (secondary_accent_color ~ '^#[0-9A-Fa-f]{6}$');
alter table public.apx_teams drop constraint if exists apx_teams_roster_visibility_valid;
alter table public.apx_teams add constraint apx_teams_roster_visibility_valid check (roster_visibility in ('members','public'));
alter table public.apx_teams drop constraint if exists apx_teams_recruitment_questions_valid;
alter table public.apx_teams add constraint apx_teams_recruitment_questions_valid check (jsonb_typeof(application_questions)='array' and jsonb_array_length(application_questions)<=8);

alter table public.apx_team_members add column if not exists roster_status text not null default 'active';
alter table public.apx_team_members drop constraint if exists apx_team_members_roster_status_valid;
alter table public.apx_team_members add constraint apx_team_members_roster_status_valid check (roster_status in ('active','inactive','on_leave','released'));
create index if not exists apx_team_members_status on public.apx_team_members(team_id,roster_status,role);

create table if not exists public.apx_team_announcements (
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.apx_teams(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 8000),
  pinned boolean not null default false, trialist_visible boolean not null default false,
  expires_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists apx_team_announcements_recent on public.apx_team_announcements(team_id,pinned desc,created_at desc);

create table if not exists public.apx_team_applications (
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.apx_teams(id) on delete cascade,
  applicant_id uuid not null references public.profiles(id) on delete cascade,
  desired_role text not null default 'player', answers jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','review','accepted','rejected')),
  reviewer_id uuid references public.profiles(id) on delete set null, reviewer_note text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (jsonb_typeof(answers)='object'), check (char_length(reviewer_note)<=2000)
);
create unique index if not exists apx_team_applications_one_active on public.apx_team_applications(team_id,applicant_id) where status in ('pending','review');
create index if not exists apx_team_applications_review on public.apx_team_applications(team_id,status,created_at desc);

alter table public.apx_team_announcements enable row level security;
alter table public.apx_team_applications enable row level security;
revoke all on public.apx_team_announcements,public.apx_team_applications from public,anon,authenticated;
grant select,insert,update,delete on public.apx_team_announcements to authenticated;
grant select,insert,update on public.apx_team_applications to authenticated;
create policy "Members read permitted announcements" on public.apx_team_announcements for select to authenticated
  using (public.apx_team_is_member(team_id) and (public.apx_team_role(team_id)<>'trialist' or trialist_visible) and (expires_at is null or expires_at>now()));
create policy "Owners and coaches publish announcements" on public.apx_team_announcements for insert to authenticated
  with check (public.apx_team_can_manage(team_id) and author_id=(select auth.uid()));
create policy "Owners and coaches update announcements" on public.apx_team_announcements for update to authenticated
  using (public.apx_team_can_manage(team_id)) with check (public.apx_team_can_manage(team_id));
create policy "Owners and coaches delete announcements" on public.apx_team_announcements for delete to authenticated
  using (public.apx_team_can_manage(team_id));
create policy "Applicants read their applications" on public.apx_team_applications for select to authenticated
  using (applicant_id=(select auth.uid()) or public.apx_team_can_manage(team_id));
create policy "Players apply to public recruiting teams" on public.apx_team_applications for insert to authenticated
  with check (applicant_id=(select auth.uid()) and exists(select 1 from public.apx_teams t where t.id=team_id and t.visibility='public' and t.recruitment_status<>'closed') and not exists(select 1 from public.apx_team_members m where m.team_id=team_id and m.user_id=(select auth.uid())));
create policy "Team managers review applications" on public.apx_team_applications for update to authenticated
  using (public.apx_team_can_manage(team_id)) with check (public.apx_team_can_manage(team_id) and reviewer_id=(select auth.uid()));

-- Keep internal activity private to team members and include roster changes.
drop policy if exists "Staff view team activity" on public.apx_team_activity;
create policy "Team members view team activity" on public.apx_team_activity for select to authenticated using (public.apx_team_is_member(team_id));

create or replace function public.apx_log_team_expansion_activity()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare target_team uuid; target_actor uuid:=auth.uid(); action_name text; details_json jsonb:='{}'::jsonb;
begin
  if tg_table_name='apx_teams' then
    target_team:=new.id;
    if new.avatar_path is distinct from old.avatar_path or new.banner_path is distinct from old.banner_path or new.accent_color is distinct from old.accent_color or new.secondary_accent_color is distinct from old.secondary_accent_color then action_name:='team_branding_updated';
    elsif new.recruitment_status is distinct from old.recruitment_status then action_name:='recruitment_status_changed';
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
drop trigger if exists apx_team_activity_roster on public.apx_team_members;
create trigger apx_team_activity_roster after update on public.apx_team_members for each row execute function public.apx_log_team_expansion_activity();
drop trigger if exists apx_team_activity_branding on public.apx_teams;
create trigger apx_team_activity_branding after update on public.apx_teams for each row execute function public.apx_log_team_expansion_activity();

create or replace function public.apx_notify_team_announcement()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
  if tg_op='INSERT' then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    select m.user_id,new.author_id,'team_announcement',new.id from public.apx_team_members m
    where m.team_id=new.team_id and m.user_id<>new.author_id and (m.role<>'trialist' or new.trialist_visible)
    on conflict(recipient_id,kind,event_id) do nothing;
    insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id,details)
    values(new.team_id,new.author_id,'announcement_published','announcement',new.id,jsonb_build_object('title',new.title));
  elsif new.title is distinct from old.title or new.body is distinct from old.body or new.pinned is distinct from old.pinned then
    insert into public.apx_team_activity(team_id,actor_id,action,resource_type,resource_id,details)
    values(new.team_id,auth.uid(),'announcement_updated','announcement',new.id,jsonb_build_object('title',new.title));
  end if;
  return new;
end;
$function$;
drop trigger if exists apx_team_announcement_events on public.apx_team_announcements;
create trigger apx_team_announcement_events after insert or update on public.apx_team_announcements for each row execute function public.apx_notify_team_announcement();

create or replace function public.apx_notify_team_application()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
  if tg_op='INSERT' then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    select m.user_id,new.applicant_id,'team_application_received',new.id from public.apx_team_members m
    where m.team_id=new.team_id and m.role in ('owner','coach')
    on conflict(recipient_id,kind,event_id) do nothing;
  elsif new.status is distinct from old.status then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    values(new.applicant_id,new.reviewer_id,'team_application_decision',new.id)
    on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
drop trigger if exists apx_team_application_events on public.apx_team_applications;
create trigger apx_team_application_events after insert or update on public.apx_team_applications for each row execute function public.apx_notify_team_application();

-- Notify roster members when a scrim is created or rescheduled.
create or replace function public.apx_notify_team_scrim()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare event_key uuid:=gen_random_uuid();
begin
  if tg_op='INSERT' or new.starts_at is distinct from old.starts_at or new.title is distinct from old.title or new.status is distinct from old.status then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    select m.user_id,coalesce(auth.uid(),new.created_by),'team_scrim',event_key from public.apx_team_members m
    where m.team_id=new.team_id and m.user_id<>coalesce(auth.uid(),new.created_by)
    on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
drop trigger if exists apx_team_scrim_notify on public.apx_team_scrims;
create trigger apx_team_scrim_notify after insert or update on public.apx_team_scrims for each row execute function public.apx_notify_team_scrim();

alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (kind in (
 'friend_request_received','friend_request_accepted','message','community','feedback_received','feedback_status_changed','feedback_reply','suggestion_status_changed','suggestion_shipped','release_published','developer_bug_report','developer_critical_bug','developer_suggestion','developer_feedback_reply','team_invitation','team_announcement','team_application_received','team_application_decision','team_scrim','team_role_changed'
));

-- Public team cards expose only public workspaces. Private member and channel data remains behind RLS.
drop policy if exists "Recruitable public teams can be discovered" on public.apx_teams;
create policy "Public teams can be discovered" on public.apx_teams for select to authenticated using (visibility='public');
drop policy if exists "Public team pages are readable" on public.apx_teams;
create policy "Public team pages are readable" on public.apx_teams for select to anon using (visibility='public');
revoke select on public.apx_teams from anon;
grant select (id,name,tag,description,organization_name,primary_game,region,visibility,recruitment_status,accent_color,secondary_accent_color,avatar_path,banner_path,recruitment_positions,recruitment_modes,recruitment_min_rank,recruitment_min_experience,recruitment_description,application_questions,roster_visibility,created_at) on public.apx_teams to anon;

drop policy if exists "Public team roster is readable" on public.apx_team_members;
create policy "Public team roster is readable" on public.apx_team_members for select to anon using (
  roster_status='active' and role<>'trialist' and exists(select 1 from public.apx_teams t where t.id=team_id and t.visibility='public' and t.roster_visibility='public')
);
revoke select on public.apx_team_members from anon;

create or replace view public.apx_public_team_roster with (security_barrier=true) as
select m.team_id,m.user_id,m.role,m.roster_group,m.game_role,m.nickname,m.joined_at,
       p.username,p.display_name,p.avatar_url
from public.apx_team_members m
join public.apx_teams t on t.id=m.team_id
join public.profiles p on p.id=m.user_id
where t.visibility='public' and t.roster_visibility='public' and m.roster_status='active' and m.role<>'trialist';
revoke all on public.apx_public_team_roster from public,authenticated,anon;
grant select on public.apx_public_team_roster to anon,authenticated;

create or replace view public.apx_public_team_profiles with (security_barrier=true) as
select id,name,tag,description,organization_name,primary_game,region,visibility,recruitment_status,accent_color,secondary_accent_color,avatar_path,banner_path,recruitment_positions,recruitment_modes,recruitment_min_rank,recruitment_min_experience,recruitment_description,application_questions,roster_visibility,created_at
from public.apx_teams where visibility='public';
revoke all on public.apx_public_team_profiles from public,authenticated,anon;
grant select on public.apx_public_team_profiles to anon,authenticated;

create policy "Public team branding can be read" on storage.objects for select to anon,authenticated
using (bucket_id='apx-team-assets' and (storage.foldername(name))[2] in ('avatar','banner') and exists(select 1 from public.apx_teams t where t.id=((storage.foldername(name))[1])::uuid and t.visibility='public'));

drop policy if exists "Team staff manage private team assets" on storage.objects;
create policy "Team staff manage private team assets" on storage.objects for all to authenticated
using (bucket_id='apx-team-assets' and public.apx_team_is_staff(((storage.foldername(name))[1])::uuid) and coalesce((storage.foldername(name))[2],'') not in ('avatar','banner','logo'))
with check (bucket_id='apx-team-assets' and public.apx_team_can_manage(((storage.foldername(name))[1])::uuid) and coalesce((storage.foldername(name))[2],'') not in ('avatar','banner','logo') and owner_id=(select auth.uid())::text);

create policy "Owners manage team banners" on storage.objects for all to authenticated
using (bucket_id='apx-team-assets' and (storage.foldername(name))[2]='banner' and public.apx_team_role(((storage.foldername(name))[1])::uuid)='owner')
with check (bucket_id='apx-team-assets' and (storage.foldername(name))[2]='banner' and public.apx_team_role(((storage.foldername(name))[1])::uuid)='owner' and owner_id=(select auth.uid())::text);

commit;
