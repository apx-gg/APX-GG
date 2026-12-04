begin;

-- Storage policies are evaluated against storage.objects across all buckets.
-- Guard the UUID cast so unrelated object names cannot fail policy evaluation.
drop policy if exists "Community members view community assets" on storage.objects;
create policy "Community members view community assets" on storage.objects for select to authenticated
  using (
    case
      when bucket_id='apx-community-assets' and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.apx_community_is_member(((storage.foldername(name))[1])::uuid)
        or exists (
          select 1 from public.apx_communities c
          where c.id=((storage.foldername(name))[1])::uuid and c.status='active' and c.visibility='public'
        )
      else false
    end
  );

drop policy if exists "Community managers upload community assets" on storage.objects;
create policy "Community managers upload community assets" on storage.objects for insert to authenticated
  with check (
    case
      when bucket_id='apx-community-assets' and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.apx_community_can_manage(((storage.foldername(name))[1])::uuid) and owner_id=(select auth.uid())::text
      else false
    end
  );

drop policy if exists "Community managers update community assets" on storage.objects;
create policy "Community managers update community assets" on storage.objects for update to authenticated
  using (
    case
      when bucket_id='apx-community-assets' and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.apx_community_can_manage(((storage.foldername(name))[1])::uuid)
      else false
    end
  )
  with check (
    case
      when bucket_id='apx-community-assets' and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.apx_community_can_manage(((storage.foldername(name))[1])::uuid) and owner_id=(select auth.uid())::text
      else false
    end
  );

drop policy if exists "Community managers delete community assets" on storage.objects;
create policy "Community managers delete community assets" on storage.objects for delete to authenticated
  using (
    case
      when bucket_id='apx-community-assets' and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.apx_community_can_manage(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

commit;
