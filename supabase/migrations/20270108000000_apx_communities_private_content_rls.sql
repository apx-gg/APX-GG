begin;

-- Restricted communities can be previewed before approval, but their roster,
-- channels, conversation, and stored assets are member-only.
drop policy if exists "Visible community rosters respect blocks" on public.apx_community_members;
create policy "Visible community rosters respect blocks" on public.apx_community_members for select to authenticated
  using (
    not public.apx_community_blocked(user_id)
    and (
      public.apx_community_is_member(community_id)
      or exists (
        select 1 from public.apx_communities c
        where c.id=community_id and c.status='active' and c.visibility='public'
      )
    )
  );

drop policy if exists "Members read community categories" on public.apx_community_categories;
create policy "Members read community categories" on public.apx_community_categories for select to authenticated
  using (public.apx_community_is_member(community_id));

drop policy if exists "Visible community channels" on public.apx_community_channels;
create policy "Visible community channels" on public.apx_community_channels for select to authenticated
  using (archived_at is null and public.apx_community_is_member(community_id));

drop policy if exists "Members read permitted community messages" on public.apx_community_messages;
create policy "Members read permitted community messages" on public.apx_community_messages for select to authenticated
  using (public.apx_community_is_member(community_id) and not public.apx_community_blocked(author_id));

drop policy if exists "Community members view community assets" on storage.objects;
create policy "Community members view community assets" on storage.objects for select to authenticated
  using (
    bucket_id='apx-community-assets'
    and (
      public.apx_community_is_member(((storage.foldername(name))[1])::uuid)
      or exists (
        select 1 from public.apx_communities c
        where c.id=((storage.foldername(name))[1])::uuid and c.status='active' and c.visibility='public'
      )
    )
  );

commit;
