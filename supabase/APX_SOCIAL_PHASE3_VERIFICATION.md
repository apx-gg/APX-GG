# APX Social Phase 3 review and verification

This runbook covers `migrations/20261203000000_social_presence_notifications.sql`.
The migration is local only; it has not been run against Supabase.

## Before applying remotely

1. Review the complete migration SQL.
2. In Supabase Realtime settings, disable **Allow public access to channels**.
   The app joins private user and presence topics, and the migration installs
   narrow policies on `realtime.messages`. Do not change this setting until
   the policies have been reviewed and the project can tolerate private
   channels only.
3. Confirm the `supabase_realtime` publication exists. The migration adds the
   required tables to it when it exists; otherwise Realtime database-change
   subscriptions need to be enabled separately.
4. Apply the migration to a disposable project first, then inspect RLS,
   publication membership, triggers, and Realtime authorization before using
   two test accounts.

## Notification checks with two disposable accounts

1. Account A sends a friend request to Account B. Confirm B sees one bell
   notification, and the row in `public.apx_notifications` has B's ID as
   `recipient_id`, A's ID as `actor_id`, and the request ID as `event_id`.
2. Refresh B and sign out/in as B. The same notification should remain; its
   row ID should not change and no duplicate row should be created.
3. B accepts the request. Confirm one `friend_request_accepted` row is created
   for A and identifies B as the actor. Confirm A receives the bell update
   without refreshing, then refresh and sign in again to verify persistence.
4. Mark a notification read and dismiss it. Verify `read_at` and
   `dismissed_at` change only on the recipient's row. Dismissal hides the row
   from the active list but keeps history data in the database.
5. While subscribed, trigger repeated Realtime events and reconnect the tab.
   Confirm the unique `(recipient_id, kind, event_id)` constraint permits one
   row and the client announces a new row at most once per session.
6. As Account A, attempt to query or update B's notifications. RLS must return
   no readable rows and allow no updates. Anonymous and unrelated third-party
   sessions must also receive no rows.

## Presence checks with two disposable accounts

1. Add A and B as friends. Open APX in one browser for each account and confirm
   each friend indicator updates through Realtime without a page reload.
2. Select `Looking for Match`, `In Lobby`, and `In Match` as A; verify B sees
   the selected state. These are manual states in this web release.
3. Leave A inactive in a focused or background tab for 30 minutes. Confirm the
   state becomes Away, then interact with APX and confirm A's chosen status is
   restored.
4. Enable Appear Offline as A. Confirm B sees Offline and A still receives
   notifications. Disable it and confirm A becomes visible again.
5. Open multiple tabs for A. Closing one tab must not mark A offline while
   another remains connected. Disconnect all A tabs and confirm B sees Offline
   after Supabase removes the Realtime presence sessions.
6. Repeat with an incoming or outgoing request but no friendship to confirm
   request participants are permitted to view presence. Check blocked users
   cannot see one another's presence.

## Architecture and current limits

- Notifications are inserted by database triggers, deduplicated by a unique
  event key, and read or dismissed only by the recipient under RLS.
- Live presence stays in Supabase Realtime Presence. Each browser tab has its
  own session entry, with a heartbeat and a 30-minute activity threshold;
  polling and Realtime callbacks do not count as activity.
- The web client can observe interaction with APX while its page is focused.
  It cannot reliably detect system-wide Windows input or external game state.
  The desktop bridge exposes an activity subscription point for future
  integration, but it is intentionally a no-op in the browser build.
- Presence subscriptions currently use one private channel per visible friend
  or pending-request participant. A later scale phase may need a server-side
  fanout strategy for accounts with very large friend lists.
- Notifications created before this migration cannot be reconstructed when
  their friend request rows have already been deleted. Pending requests are
  backfilled when the migration is applied.
- The two-account behavior checks above have not been run because the migration
  has not been applied and no disposable authenticated accounts were provided.
