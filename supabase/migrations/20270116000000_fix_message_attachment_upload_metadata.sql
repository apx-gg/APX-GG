begin;

-- Supabase Storage checks INSERT policies before uploading and supplies the
-- declared byte count as metadata.contentLength at that stage. The finalized
-- object uses metadata.size. Accept either field while keeping the same
-- per-type limits and conversation ownership checks.
drop policy if exists "Users can upload attachments to their own conversation folder" on storage.objects;

create policy "Users can upload attachments to their own conversation folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'apx-message-attachments'
    and name ~* (
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
      || (select auth.uid())::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|mp4|webm|pdf|txt|zip)$'
    )
    and exists (
      select 1 from public.apx_direct_conversations c
      where c.id::text = split_part(name, '/', 1)
        and public.apx_direct_conversation_member(c.id)
    )
    and case
      when coalesce(metadata->>'size', metadata->>'contentLength', '') ~ '^[0-9]+$' then
        case metadata->>'mimetype'
          when 'image/jpeg' then name ~* '[.](jpg|jpeg)$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 10485760
          when 'image/png' then name ~* '[.]png$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 10485760
          when 'image/webp' then name ~* '[.]webp$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 10485760
          when 'video/mp4' then name ~* '[.]mp4$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 104857600
          when 'video/webm' then name ~* '[.]webm$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 104857600
          when 'application/pdf' then name ~* '[.]pdf$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 26214400
          when 'text/plain' then name ~* '[.]txt$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 26214400
          when 'application/zip' then name ~* '[.]zip$' and coalesce(metadata->>'size', metadata->>'contentLength')::bigint between 1 and 26214400
          else false
        end
      else false
    end
  );

commit;
