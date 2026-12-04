begin;

-- Message inserts must not let a member manufacture moderation metadata.
revoke insert on public.apx_community_messages from authenticated;
grant insert (community_id,channel_id,author_id,body)
  on public.apx_community_messages to authenticated;

commit;
