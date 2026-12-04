begin;

create or replace function public.apx_cancel_community_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller uuid := (select auth.uid());
  event_row public.apx_community_events%rowtype;
begin
  if caller is null then
    raise exception using errcode = '28000', message = 'Sign in to cancel this event';
  end if;

  select * into event_row
  from public.apx_community_events e
  where e.id = p_event_id and e.status = 'scheduled' and e.ends_at > now()
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'This event is no longer available';
  end if;
  if caller <> event_row.host_id and not public.apx_community_can_manage(event_row.community_id) then
    raise exception using errcode = '42501', message = 'Only the event host or community staff can cancel this event';
  end if;

  update public.apx_community_events
  set status = 'cancelled', updated_at = now()
  where id = p_event_id;

  insert into public.apx_community_audit(community_id, actor_id, action, resource_type, resource_id, details)
  values (event_row.community_id, caller, 'event_cancelled', 'event', p_event_id, jsonb_build_object('title', event_row.title));
end;
$function$;

revoke all on function public.apx_cancel_community_event(uuid) from public, anon;
grant execute on function public.apx_cancel_community_event(uuid) to authenticated;

commit;
