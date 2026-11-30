begin;

create table public.apx_group_member_suggestions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.apx_direct_conversations(id) on delete cascade,
  suggested_user_id uuid not null references public.profiles(id) on delete cascade,
  suggested_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  constraint apx_group_member_suggestion_not_self check (suggested_user_id <> suggested_by)
);

create unique index apx_group_member_suggestion_pending_unique
  on public.apx_group_member_suggestions(conversation_id, suggested_user_id)
  where status = 'pending';
create index apx_group_member_suggestions_group_status
  on public.apx_group_member_suggestions(conversation_id, status, created_at desc);

alter table public.apx_group_member_suggestions enable row level security;
revoke all on table public.apx_group_member_suggestions from public, anon, authenticated;
grant select on table public.apx_group_member_suggestions to authenticated;

create policy "Group members can view suggestions"
  on public.apx_group_member_suggestions for select to authenticated
  using (public.apx_direct_conversation_member(conversation_id));

create function public.suggest_apx_group_member(p_conversation_id uuid, p_suggested_user_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  caller_role text;
  suggestion_id uuid;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select m.role into caller_role
  from public.apx_direct_conversation_members m
  join public.apx_direct_conversations c on c.id = m.conversation_id
  where m.conversation_id = p_conversation_id and m.user_id = caller_id and c.conversation_type = 'group'
    and public.apx_direct_conversation_member(p_conversation_id, caller_id);
  if caller_role is distinct from 'member' then
    raise exception using errcode = '42501', message = 'Only regular group members can submit a suggestion';
  end if;
  if p_suggested_user_id = caller_id then raise exception using errcode = '22023', message = 'You cannot suggest yourself'; end if;
  if exists (select 1 from public.apx_direct_conversation_members m where m.conversation_id = p_conversation_id and m.user_id = p_suggested_user_id) then
    raise exception using errcode = '22023', message = 'That player is already in this group';
  end if;
  if exists (select 1 from public.apx_direct_conversations c where c.id = p_conversation_id and c.delete_after <= pg_catalog.now()) then
    raise exception using errcode = '42501', message = 'This group is scheduled for deletion and can no longer be changed';
  end if;
  if not exists (
    select 1 from public.friendships f
    where f.user_one_id = least(caller_id, p_suggested_user_id)
      and f.user_two_id = greatest(caller_id, p_suggested_user_id)
  ) then raise exception using errcode = '42501', message = 'You can suggest only one of your APX friends'; end if;
  if exists (
    select 1 from public.apx_direct_conversation_members m
    where m.conversation_id = p_conversation_id and exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = p_suggested_user_id and b.blocked_id = m.user_id)
         or (b.blocker_id = m.user_id and b.blocked_id = p_suggested_user_id)
    )
  ) then raise exception using errcode = '42501', message = 'That player cannot be suggested because of a block'; end if;
  insert into public.apx_group_member_suggestions(conversation_id, suggested_user_id, suggested_by)
  values (p_conversation_id, p_suggested_user_id, caller_id)
  returning id into suggestion_id;
  return suggestion_id;
exception when unique_violation then
  raise exception using errcode = '23505', message = 'A pending suggestion for that player already exists';
end;
$function$;
revoke all on function public.suggest_apx_group_member(uuid,uuid) from public, anon;
grant execute on function public.suggest_apx_group_member(uuid,uuid) to authenticated;

create function public.suggest_apx_group_members(p_conversation_id uuid, p_suggested_user_ids uuid[])
returns integer language plpgsql security definer set search_path = ''
as $function$
declare
  target_id uuid;
  submitted_count integer := 0;
begin
  if pg_catalog.cardinality(coalesce(p_suggested_user_ids, '{}'::uuid[])) = 0 then
    raise exception using errcode = '22023', message = 'Choose at least one APX friend';
  end if;
  if pg_catalog.cardinality(p_suggested_user_ids) > 25 then
    raise exception using errcode = '22023', message = 'You can suggest up to 25 players at once';
  end if;
  for target_id in
    select distinct ids.player_id from pg_catalog.unnest(p_suggested_user_ids) as ids(player_id) where ids.player_id is not null
  loop
    perform public.suggest_apx_group_member(p_conversation_id, target_id);
    submitted_count := submitted_count + 1;
  end loop;
  return submitted_count;
end;
$function$;
revoke all on function public.suggest_apx_group_members(uuid,uuid[]) from public, anon;
grant execute on function public.suggest_apx_group_members(uuid,uuid[]) to authenticated;

create function public.review_apx_group_member_suggestion(p_suggestion_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  suggestion public.apx_group_member_suggestions%rowtype;
  reviewer_role text;
begin
  if caller_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  select * into suggestion from public.apx_group_member_suggestions s where s.id = p_suggestion_id for update;
  if not found or suggestion.status <> 'pending' then raise exception using errcode = '22023', message = 'This suggestion is no longer pending'; end if;
  select m.role into reviewer_role
  from public.apx_direct_conversation_members m
  where m.conversation_id = suggestion.conversation_id and m.user_id = caller_id
    and public.apx_direct_conversation_member(suggestion.conversation_id, caller_id);
  if coalesce(reviewer_role, '') not in ('admin', 'operator') then raise exception using errcode = '42501', message = 'Only an operator or admin can review suggestions'; end if;
  if exists (select 1 from public.apx_direct_conversations c where c.id = suggestion.conversation_id and c.delete_after <= pg_catalog.now()) then
    raise exception using errcode = '42501', message = 'This group is scheduled for deletion and can no longer be changed';
  end if;
  if p_approve then
    if not exists (
      select 1 from public.friendships f
      where f.user_one_id = least(suggestion.suggested_by, suggestion.suggested_user_id)
        and f.user_two_id = greatest(suggestion.suggested_by, suggestion.suggested_user_id)
    ) then raise exception using errcode = '42501', message = 'The suggested player is no longer connected to the member who suggested them'; end if;
    if exists (
      select 1 from public.apx_direct_conversation_members m
      where m.conversation_id = suggestion.conversation_id and exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = suggestion.suggested_user_id and b.blocked_id = m.user_id)
           or (b.blocker_id = m.user_id and b.blocked_id = suggestion.suggested_user_id)
      )
    ) then raise exception using errcode = '42501', message = 'The suggested player cannot join because of a block'; end if;
    insert into public.apx_direct_conversation_members(conversation_id, user_id, added_by)
    values (suggestion.conversation_id, suggestion.suggested_user_id, caller_id)
    on conflict (conversation_id, user_id) do nothing;
    update public.apx_direct_conversations set delete_after = null where id = suggestion.conversation_id;
  end if;
  update public.apx_group_member_suggestions
  set status = case when p_approve then 'approved' else 'declined' end,
      reviewed_by = caller_id, reviewed_at = pg_catalog.now()
  where id = p_suggestion_id;
end;
$function$;
revoke all on function public.review_apx_group_member_suggestion(uuid,boolean) from public, anon;
grant execute on function public.review_apx_group_member_suggestion(uuid,boolean) to authenticated;

commit;
