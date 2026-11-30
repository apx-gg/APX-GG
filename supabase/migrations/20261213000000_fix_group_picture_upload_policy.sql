begin;

-- Keep group-picture uploads restricted to the authenticated operator/admin's
-- own folder. Check membership and role directly here instead of nesting the
-- apx_group_role helper inside Storage RLS; the membership SELECT policy still
-- limits this lookup to the caller's own memberships.
drop policy if exists "APX group members can upload their own group pictures"
  on storage.objects;

create policy "APX group members can upload their own group pictures"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'apx-group-pictures'
    and name ~* (
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
      || (select auth.uid())::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'
    )
    and metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
    and coalesce(metadata->>'size', '') ~ '^[0-9]+$'
    and (metadata->>'size')::bigint between 1 and 5242880
    and exists (
      select 1
      from public.apx_direct_conversation_members m
      join public.apx_direct_conversations c on c.id = m.conversation_id
      where m.conversation_id = split_part(name, '/', 1)::uuid
        and m.user_id = (select auth.uid())
        and m.role in ('admin', 'operator')
        and c.conversation_type = 'group'
    )
  );

commit;
