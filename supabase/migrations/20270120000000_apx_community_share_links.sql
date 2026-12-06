begin;

-- Community share links reuse the existing invite token and acceptance flow.
-- NULL expiry/use limits mean a link stays valid until an owner revokes it.
alter table public.apx_community_invites
  alter column expires_at drop not null,
  alter column max_uses drop not null;

alter table public.apx_community_invites
  add column if not exists link_lifetime text not null default 'seven_days';

alter table public.apx_community_invites
  drop constraint if exists apx_community_invite_expiry,
  drop constraint if exists apx_community_invite_use_count,
  drop constraint if exists apx_community_invites_max_uses_check,
  drop constraint if exists apx_community_invites_link_lifetime_check,
  add constraint apx_community_invite_expiry check (expires_at is null or expires_at > created_at),
  add constraint apx_community_invite_use_count check (max_uses is null or use_count <= max_uses),
  add constraint apx_community_invites_max_uses_check check (max_uses is null or max_uses between 1 and 500),
  add constraint apx_community_invites_link_lifetime_check check (link_lifetime in ('seven_days','permanent','six_hours','one_time'));

drop index if exists public.apx_community_invites_one_targeted_pending;
create unique index apx_community_invites_one_targeted_pending
  on public.apx_community_invites(community_id,invitee_id)
  where invitee_id is not null and revoked_at is null and (max_uses is null or use_count < max_uses);

create or replace function public.apx_create_community_share_link(p_community_id uuid,p_lifetime text)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); invite_token uuid;
begin
  if caller is null or not public.apx_community_can_manage(p_community_id) then
    raise exception using errcode='42501',message='Only community owners and admins can create share links';
  end if;
  if p_lifetime is null or p_lifetime not in ('permanent','six_hours','one_time') then
    raise exception using errcode='22023',message='Choose a supported share link duration';
  end if;
  insert into public.apx_community_invites(community_id,invitee_id,created_by,expires_at,max_uses,link_lifetime)
  values(
    p_community_id,
    null,
    caller,
    case when p_lifetime='six_hours' then now()+interval '6 hours' else null end,
    case when p_lifetime='one_time' then 1 else null end,
    p_lifetime
  ) returning token into invite_token;
  return invite_token;
end;
$function$;
revoke all on function public.apx_create_community_share_link(uuid,text) from public,anon;
grant execute on function public.apx_create_community_share_link(uuid,text) to authenticated;

create or replace function public.apx_revoke_community_share_link(p_invite_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=(select auth.uid()); target_community uuid; target_lifetime text;
begin
  select i.community_id,i.link_lifetime into target_community,target_lifetime
  from public.apx_community_invites i
  where i.id=p_invite_id and i.invitee_id is null
  for update;
  if target_community is null or caller is null or not public.apx_community_can_manage(target_community) then
    raise exception using errcode='42501',message='You cannot revoke this community share link';
  end if;
  update public.apx_community_invites set revoked_at=now() where id=p_invite_id and revoked_at is null;
  if not found then raise exception using errcode='55000',message='This share link is already revoked'; end if;
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id,details)
  values(target_community,caller,'share_link_revoked','invite',p_invite_id,jsonb_build_object('lifetime',target_lifetime));
end;
$function$;
revoke all on function public.apx_revoke_community_share_link(uuid) from public,anon;
grant execute on function public.apx_revoke_community_share_link(uuid) to authenticated;

-- Every existing active community gets one owner-managed permanent link; the
-- trigger gives all communities created after this migration the same starting point.
insert into public.apx_community_invites(community_id,invitee_id,created_by,expires_at,max_uses,link_lifetime)
select c.id,null,c.owner_id,null,null,'permanent'
from public.apx_communities c
where c.status='active'
  and not exists (
  select 1 from public.apx_community_invites i
  where i.community_id=c.id and i.invitee_id is null and i.link_lifetime='permanent' and i.revoked_at is null
);

create or replace function public.apx_create_default_community_share_link()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare invite_id uuid;
begin
  insert into public.apx_community_invites(community_id,invitee_id,created_by,expires_at,max_uses,link_lifetime)
  values(new.id,null,new.owner_id,null,null,'permanent') returning id into invite_id;
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id,details)
  values(new.id,new.owner_id,'share_link_created','invite',invite_id,jsonb_build_object('lifetime','permanent','source','community_created'));
  return new;
end;
$function$;
revoke all on function public.apx_create_default_community_share_link() from public,anon,authenticated;
drop trigger if exists apx_community_default_share_link on public.apx_communities;
create trigger apx_community_default_share_link after insert on public.apx_communities
  for each row execute function public.apx_create_default_community_share_link();

drop function if exists public.apx_preview_community_invite(uuid,uuid);
create function public.apx_preview_community_invite(p_invite_id uuid default null,p_token uuid default null)
returns table(invite_id uuid,token uuid,community_id uuid,community_name text,community_handle text,community_description text,community_kind text,expires_at timestamptz,invitee_id uuid,link_lifetime text)
language sql stable security definer set search_path = '' as $function$
  select i.id,i.token,c.id,c.name,c.handle,c.description,c.kind,i.expires_at,i.invitee_id,i.link_lifetime
  from public.apx_community_invites i join public.apx_communities c on c.id=i.community_id
  where c.status='active' and i.revoked_at is null and (i.expires_at is null or i.expires_at>now())
    and (i.max_uses is null or i.use_count<i.max_uses)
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
  select * into invite_row from public.apx_community_invites i
  where i.token=p_token and i.revoked_at is null and (i.expires_at is null or i.expires_at>now())
    and (i.max_uses is null or i.use_count<i.max_uses)
  for update;
  if not found or (invite_row.invitee_id is not null and invite_row.invitee_id<>caller) then
    raise exception using errcode='42501',message='This invitation is invalid, expired, or intended for another player';
  end if;
  if not exists(select 1 from public.apx_communities c where c.id=invite_row.community_id and c.status='active') then
    raise exception using errcode='P0002',message='Community not found';
  end if;
  if exists(select 1 from public.user_blocks b where (b.blocker_id=caller and b.blocked_id=invite_row.created_by) or (b.blocker_id=invite_row.created_by and b.blocked_id=caller)) then
    raise exception using errcode='42501',message='You cannot accept this invitation';
  end if;
  insert into public.apx_community_members(community_id,user_id,role)
  values(invite_row.community_id,caller,'member') on conflict do nothing;
  update public.apx_community_invites set use_count=use_count+1 where id=invite_row.id;
  insert into public.apx_community_audit(community_id,actor_id,action,target_user_id,resource_type,resource_id)
  values(invite_row.community_id,caller,'invite_accepted',caller,'invite',invite_row.id);
  return invite_row.community_id;
end;
$function$;
revoke all on function public.apx_accept_community_invite(uuid) from public,anon;
grant execute on function public.apx_accept_community_invite(uuid) to authenticated;

commit;
