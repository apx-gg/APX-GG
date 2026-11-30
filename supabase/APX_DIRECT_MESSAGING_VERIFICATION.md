# APX Direct Messaging Verification

Do not run the migration until it has been reviewed and explicitly approved.
The local migration is `migrations/20261207000000_apx_direct_messaging.sql`.

## Two-account functional checks

Use two disposable, email-verified accounts that are already APX friends.

1. Sign both accounts in. From each account, open Messages and start/select the
   same one-to-one conversation. Confirm there is one conversation row, not two.
2. Send text from Account A. Confirm it appears for Account B without refresh
   (Realtime), then remains after refresh and logout/login.
3. Send a JPG/PNG/WebP image, MP4/WebM clip, PDF, TXT, and ZIP file within the
   documented limits. Open the media from Account B and verify the URL is a
   temporary signed URL. Confirm oversized and unsupported files are rejected.
4. Reply to a message, add/remove a reaction, edit a message, and delete a
   message. Confirm edits/deletions affect both participants. Deleted messages
   show a removal marker; their attachment reference is cleared and the object
   is removed where Storage permits.
5. Search for a player, conversation, and older message. Confirm a search hit
   opens the matching conversation and scrolls to the message.
6. Block the other participant from the existing APX Social block feature.
   Confirm the existing history remains visible, but starting a conversation,
   sending, editing, reacting, and uploading a new attachment are denied.
7. Confirm a message notification is added to the existing APX notification
   center and that the existing bell popup/ping behavior handles it.
8. Confirm no message read/seen/unread indicator or message-read state exists.

## Authorization checks

1. While authenticated as Account C (not a participant), query the direct
   conversation, message, and reaction tables using Account A's conversation
   ID. Queries must return no rows; writes through the RPCs must fail.
2. Try sending a message with another user's ID, a conversation the caller
   does not belong to, a reply from a different conversation, or a forged
   attachment path. Each attempt must fail.
3. Try reading an attachment as Account C and uploading/deleting under another
   user's folder. Storage must deny each operation.
4. Confirm the `apx-message-attachments` bucket is private and has the MIME and
   100 MiB global limits described in the migration. Per-category limits are
   enforced in Storage policies as well as in the UI and message RPC.

## Read-only migration verification

After approval and application, run this query in the Supabase SQL Editor:

```sql
select jsonb_build_object(
  'conversations_rls', (select relrowsecurity from pg_catalog.pg_class where oid = 'public.apx_direct_conversations'::regclass),
  'messages_rls', (select relrowsecurity from pg_catalog.pg_class where oid = 'public.apx_direct_messages'::regclass),
  'reactions_rls', (select relrowsecurity from pg_catalog.pg_class where oid = 'public.apx_direct_message_reactions'::regclass),
  'private_bucket', (select not b.public from storage.buckets b where b.id = 'apx-message-attachments'),
  'messages_realtime', exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'apx_direct_messages')
) as verification;
```

Expected results are `true`. This query does not read or reveal message content.
