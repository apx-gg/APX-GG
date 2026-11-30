# APX Social database verification plan

This plan is for the migration `20261201000000_add_apx_social_foundation.sql`.
Run it against a disposable Supabase project or local Supabase instance after
reviewing and applying the migration. Do not use another user's production data
as test data.

## Schema and access checks

1. Confirm `profile_games`, `friend_requests`, `friendships`, and `user_blocks`
   exist and have row-level security enabled.
2. Confirm authenticated users can read public selected-game IDs and only
   relationship records in which they participate. A user can read only blocks
   that they created. Anonymous users have no access to these tables.
3. Confirm authenticated users have no direct insert, update, or delete grants
   on request, friendship, or block tables. The seven relationship operations
   should be executable by `authenticated` only.
4. Confirm profile discovery queries select only `id`, `username`,
   `display_name`, `avatar_url`, and any explicitly public profile fields such
   as selected games. Do not query `auth.users` or return email/account metadata.

## Two-account behavior checks

Using disposable accounts A and B:

1. A can add and remove supported game IDs on A's profile; A cannot add or
   remove a game for B. Unsupported game IDs and duplicate selections fail.
2. A cannot request A. A can request B. Repeating the request or attempting a
   reverse pending request fails without creating another row.
3. B can accept the incoming request. Exactly one canonical friendship row is
   created; the pending request disappears. Neither account can create or edit
   friendship rows directly.
4. Verify B can also decline an incoming request and A can cancel an outgoing
   request. The non-owner cannot perform either action.
5. Either friend can remove the relationship. The relationship disappears for
   both users.
6. With a friendship and/or pending request present, A blocks B. The block is
   recorded for A, the friendship and both-direction pending request are
   removed, and subsequent requests/acceptance fail while either-direction
   block exists. B cannot remove A's block or inspect A's private block list.
7. A can unblock B; requests can then be sent again. Unblocking does not
   restore the removed friendship or requests.
8. Repeat unauthorized RPC calls while signed out and with a third account C;
   they must fail or affect no records outside the caller's allowed pair.

## Concurrency check

Send requests for the same pair from two authenticated sessions at nearly the
same time. At most one pending request should exist. Race an accept with a block
for the same pair; after both transactions finish there must be no friendship
or pending request if the block succeeded. The pair-scoped transaction lock
serializes these operations.

This repository currently has no configured local Supabase database test
runner, so these database checks have not been executed as part of the local
build. The migration has not been applied to the remote project.

## Phase 2 profile-game extension checks

After separately reviewing and applying
`20261202000000_extend_apx_social_profiles.sql`:

1. Confirm the supported game constraint allows the seven IDs in the migration
   and rejects any other value. Existing four-game selections remain intact.
2. Confirm the new public fields (`is_main`, `platform`, `in_game_username`,
   `last_played_at`, and `updated_at`) are readable to authenticated users.
   Anonymous users should still have no table access.
3. As account A, set platform, gamertag, and last-played time for A's game.
   Confirm A cannot update account B's row and cannot change `is_main` directly.
4. Call `set_main_profile_game` for a game on A's profile. Confirm only one
   row for A has `is_main = true`; selecting an unowned game and calling while
   signed out must fail.
5. Attempt a future `last_played_at` and out-of-range platform/gamertag values;
   the database should reject them.
6. As A, call `get_player_relationship_status` for B while testing no
   relationship, each request direction, friendship, and either-direction
   block. It should return only the relationship state and never profile or
   account details. Signed-out calls must fail.

The Phase 2 migration is local only and has not been applied remotely. UI
verification should use two disposable verified accounts and cover search,
public profiles, request actions, blocking, game editing, and mobile layout.
