begin;

-- Let authenticated members rename only the group conversations they belong to.
create or replace function public.rename_apx_group_conversation(
  p_conversation_id uuid,
  p_title text
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  clean_title text := nullif(pg_catalog.btrim(coalesce(p_title, '')), '');
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if clean_title is not null and pg_catalog.char_length(clean_title) > 48 then
    raise exception using errcode = '22023', message = 'Group name must be 48 characters or fewer';
  end if;
  if not exists (
    select 1 from public.apx_direct_conversations c
    where c.id = p_conversation_id
      and c.conversation_type = 'group'
      and public.apx_direct_conversation_member(c.id, caller_id)
  ) then
    raise exception using errcode = '42501', message = 'You are not a member of this group';
  end if;

  update public.apx_direct_conversations
  set title = clean_title
  where id = p_conversation_id and conversation_type = 'group';
end;
$function$;

revoke all on function public.rename_apx_group_conversation(uuid, text) from public, anon;
grant execute on function public.rename_apx_group_conversation(uuid, text) to authenticated;

commit;
