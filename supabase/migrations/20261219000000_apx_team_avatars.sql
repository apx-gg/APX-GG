begin;

alter table public.apx_teams add column if not exists avatar_path text;
alter table public.profiles add column if not exists team_badge_team_id uuid references public.apx_teams(id) on delete set null;
grant select (team_badge_team_id) on public.profiles to anon, authenticated;

create or replace function public.apx_set_profile_team_badge(p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception using errcode='42501', message='Sign in to equip a team badge'; end if;
  if p_team_id is not null and not exists (
    select 1 from public.apx_team_members m where m.team_id=p_team_id and m.user_id=auth.uid()
  ) then raise exception using errcode='42501', message='You can only equip a badge from a team you belong to'; end if;
  update public.profiles set team_badge_team_id=p_team_id where id=auth.uid();
end;
$function$;
revoke all on function public.apx_set_profile_team_badge(uuid) from public, anon;
grant execute on function public.apx_set_profile_team_badge(uuid) to authenticated;

-- Storage RLS evaluates policies across buckets. These feedback policies used
-- direct table reads, but authenticated users deliberately lack table SELECT.
-- Move the ownership check into a tightly scoped definer function.
create or replace function public.apx_feedback_storage_reporter(p_feedback_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.apx_user_feedback f
    where f.id::text = p_feedback_id and f.reporter_id = (select auth.uid())
  );
$function$;
revoke all on function public.apx_feedback_storage_reporter(text) from public, anon;
grant execute on function public.apx_feedback_storage_reporter(text) to authenticated;

drop policy if exists "Feedback owners and admins can view private feedback uploads" on storage.objects;
create policy "Feedback owners and admins can view private feedback uploads"
  on storage.objects for select to authenticated
  using (bucket_id='apx-feedback-attachments' and (public.is_apx_feedback_admin() or public.apx_feedback_storage_reporter((storage.foldername(name))[2])));

drop policy if exists "Feedback owners upload only into their own report folders" on storage.objects;
create policy "Feedback owners upload only into their own report folders"
  on storage.objects for insert to authenticated
  with check (bucket_id='apx-feedback-attachments' and (storage.foldername(name))[1]=(select auth.uid())::text and public.apx_feedback_storage_reporter((storage.foldername(name))[2]));

drop policy if exists "Feedback owners or admins delete private feedback uploads" on storage.objects;
create policy "Feedback owners or admins delete private feedback uploads"
  on storage.objects for delete to authenticated
  using (bucket_id='apx-feedback-attachments' and (public.is_apx_feedback_admin() or ((storage.foldername(name))[1]=(select auth.uid())::text and public.apx_feedback_storage_reporter((storage.foldername(name))[2]))));

drop policy if exists "Managers update channels" on public.apx_team_channels;
create policy "Owners update channels" on public.apx_team_channels
  for update to authenticated
  using (public.apx_team_role(team_id)='owner')
  with check (public.apx_team_role(team_id)='owner');

drop policy if exists "Team staff manage private team assets" on storage.objects;
create policy "Team staff manage private team assets" on storage.objects
  for all to authenticated
  using (
    bucket_id='apx-team-assets'
    and public.apx_team_is_staff(((storage.foldername(name))[1])::uuid)
    and coalesce((storage.foldername(name))[2], '') <> 'avatar'
  )
  with check (
    bucket_id='apx-team-assets'
    and public.apx_team_can_manage(((storage.foldername(name))[1])::uuid)
    and coalesce((storage.foldername(name))[2], '') <> 'avatar'
    and owner_id=(select auth.uid())::text
  );

create policy "Team owners manage team avatar" on storage.objects
  for all to authenticated
  using (
    bucket_id='apx-team-assets'
    and (storage.foldername(name))[2]='avatar'
    and public.apx_team_role(((storage.foldername(name))[1])::uuid)='owner'
  )
  with check (
    bucket_id='apx-team-assets'
    and (storage.foldername(name))[2]='avatar'
    and public.apx_team_role(((storage.foldername(name))[1])::uuid)='owner'
    and owner_id=(select auth.uid())::text
  );

commit;
