-- Typing indicators are ephemeral Realtime broadcasts, not persisted messages.
-- Keep channel access limited to unblocked participants in that conversation.
create or replace function public.can_access_apx_direct_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.apx_direct_conversations c
    where p_topic = 'apx-direct:' || c.id::text
      and (select auth.uid()) in (c.user_one_id, c.user_two_id)
      and not public.apx_direct_pair_is_blocked(c.user_one_id, c.user_two_id)
  );
$function$;

revoke all on function public.can_access_apx_direct_topic(text) from public, anon;
grant execute on function public.can_access_apx_direct_topic(text) to authenticated;

drop policy if exists "Conversation participants can broadcast typing state" on realtime.messages;
create policy "Conversation participants can broadcast typing state"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.can_access_apx_direct_topic(realtime.topic())
  );
