begin;

alter table public.apx_community_lfg_participants
  add column id uuid not null default gen_random_uuid();
create unique index apx_community_lfg_participants_id on public.apx_community_lfg_participants(id);

drop policy if exists "Members read LFG participants" on public.apx_community_lfg_participants;
create policy "Members read LFG participants" on public.apx_community_lfg_participants for select to authenticated
  using (
    public.apx_community_is_member(community_id)
    and not public.apx_community_blocked(user_id)
    and (
      status in ('host','joined','waitlist','declined')
      or user_id=(select auth.uid())
      or exists(select 1 from public.apx_community_lfg_posts p where p.id=post_id and (p.creator_id=(select auth.uid()) or public.apx_community_can_manage(p.community_id)))
    )
  );

create or replace function public.apx_list_community_lfg_requests(p_post_id uuid)
returns table(user_id uuid,status text,created_at timestamptz,profile jsonb)
language sql stable security definer set search_path = '' as $function$
  select m.user_id,m.status,m.created_at,
    jsonb_build_object('username',p.username,'display_name',p.display_name,'avatar_url',p.avatar_url)
  from public.apx_community_lfg_posts post
  join public.apx_community_lfg_participants m on m.post_id=post.id and m.status='requested'
  join public.profiles p on p.id=m.user_id
  where post.id=p_post_id and post.expires_at>now() and post.status in ('open','full')
    and (post.creator_id=(select auth.uid()) or public.apx_community_can_manage(post.community_id))
    and not public.apx_community_blocked(m.user_id)
  order by m.created_at,m.user_id;
$function$;
revoke all on function public.apx_list_community_lfg_requests(uuid) from public,anon;
grant execute on function public.apx_list_community_lfg_requests(uuid) to authenticated;

alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (kind in (
  'friend_request_received','friend_request_accepted','message','community','community_invitation',
  'community_join_request','community_join_approved','community_join_declined','community_lfg_request','community_lfg_approved','community_lfg_declined',
  'feedback_received','feedback_status_changed','feedback_reply','suggestion_status_changed','suggestion_shipped',
  'release_published','developer_bug_report','developer_critical_bug','developer_suggestion','developer_feedback_reply',
  'team_invitation','team_announcement','team_application_received','team_application_decision','team_scrim','team_role_changed',
  'economy_reward','economy_level','economy_achievement','economy_purchase','economy_event','roadmap_update','roadmap_release'
));

create or replace function public.apx_notify_community_lfg_change()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare recipient uuid; actor uuid; notification_kind text;
begin
  if tg_op='INSERT' and new.status='requested' then
    select p.creator_id into recipient from public.apx_community_lfg_posts p where p.id=new.post_id;
    actor:=new.user_id;
    notification_kind:='community_lfg_request';
  elsif tg_op='UPDATE' and old.status='requested' and new.status in ('joined','declined') then
    recipient:=new.user_id;
    actor:=auth.uid();
    notification_kind:=case when new.status='joined' then 'community_lfg_approved' else 'community_lfg_declined' end;
  else
    return new;
  end if;
  if recipient is not null then
    insert into public.apx_notifications(recipient_id,actor_id,kind,event_id)
    values(recipient,actor,notification_kind,new.id)
    on conflict(recipient_id,kind,event_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function public.apx_notify_community_lfg_change() from public,anon,authenticated;
create trigger apx_community_lfg_request_notification after insert on public.apx_community_lfg_participants
  for each row execute function public.apx_notify_community_lfg_change();
create trigger apx_community_lfg_decision_notification after update of status on public.apx_community_lfg_participants
  for each row execute function public.apx_notify_community_lfg_change();

commit;
