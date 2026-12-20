# APX-INT-010 · Live integration recovery

20 December 2026 UTC · Windows base 0bea156 · **Production schema restored · in-app source approval pending**

## Production follow-up from 9e2d239

Authenticated CLI access confirmed the linked production project matched the desktop configuration. All ten Intel versions were absent. No existing Intel tables or functions were found. Auth and admin prerequisites were present. The physical backup list was empty and PITR disabled. The user explicitly approved an atomic Intel-only change without a full restore point.

The ten files from 20270123 through 20270201 ran in order in one guarded transaction with history records and PostgREST cache reload. Transaction checks required 38 RLS tables, 34 policies, 84 indexes, eight Steam mappings and restricted worker access. Post-commit migration list matched all ten. The unrelated 20270122 Feedback file remains unapplied. No reset, release, scheduler or paid AI operation.

Postflight confirmed 15 games and 23 sources. All 38 anonymous table reads and intel_cache_ttl changed from missing to 401/42501. Worker claims are unavailable to anonymous and authenticated clients and granted to service_role. The Ask preflight remains 404. A separate direct ingestion rehearsal using intel_claim and intel_integrity_finish with evidence disabled returned eight successful jobs and 160 authenticated readable rows in disposable PostgreSQL.

**Still open** · Production reviews, approved authorities and articles were zero at follow-up. Use a signed-in APX administrator in Intel → Administration to review each Steam mapping, enable ingestion and save the review. CLI project access does not grant an APX staff identity. Run a bounded server ingestion after approval and verify the live signed-in checklist below. The original UI trace remains unverified. The earlier diagnosis and plan below describe the pre-migration state.

## Original diagnosis before migration

The desktop publishable configuration matches the linked project. Using the same URL and publishable key, auth settings returned HTTP 200. GET /rest/v1/intel_games?select=*&limit=0 and all 37 other expected public Intel tables returned HTTP 404 PGRST205 (relation absent from the exposed schema cache). This includes intel_sources, intel_categories, intel_profiles, intel_preferences and intel_articles. GET /rest/v1/rpc/intel_cache_ttl returned 404 PGRST202. OPTIONS /functions/v1/ask-intel returned 404. No inference request was sent. Anonymous profile_games and apx_onboarding_state reads returned 401/42501, consistent with access control.

IntelPage previously threw one generic error if any of seven reads failed. The missing catalogue API alone is sufficient to reproduce that failure. API results cannot distinguish missing SQL migrations from schema exposure or cache drift. The original APX window was present but did not expose readable Intel controls during inspection. Its signed-in network trace, session validity and account permissions are unverified. No user tokens extracted. CLI project listing reported missing authentication. No hosted writes, resets, deploys or scheduler activation.

Reproduce the sanitized probe from the checkout with node --env-file=../windows/.env.local --experimental-strip-types scripts/intel/hosted-check.mjs. It uses empty projections by row count, no private records, plus auth settings and an Edge preflight.

## Original migration and initial population plan

1. Authorization covers Intel migrations and verified ingestion after checks. Authenticate the existing CLI locally. Confirm linked project and restore point, backup date and ability to restore. Stop if unavailable.
2. Compare remote migration history against the ten Intel files dated 20270123 through 20270201. Check pg_class, pg_proc, pg_indexes, pg_policies, grants, PostgREST exposure, auth.users and feedback admin helpers. Isolated reference has 38 tables with RLS, 34 policies and 84 indexes. Actual hosted policy, index, registry, migration and function inventories require admin access. Do not assume absent objects from REST alone.
3. If objects already exist, reconcile schema and cache before any DDL. Otherwise review only missing Intel migrations in filename order against a restored staging copy, then apply only matching pending migrations through controlled migration tooling. Never bulk push unrelated changes. Stop on conflicts. Preserve RLS and recheck authenticated reads and cross-account isolation before seeding.
4. Review exact current Steam app IDs, authority bindings, endpoints and provider permissions. Use the authenticated Intel administrator's intel_configure for approved sources only. Keep AI, notifications and scheduling off. Use a bounded trusted server run of scripts/intel/ingest.mjs with server-only configuration and INTEL_INGESTION enabled for the process. Check leases, additions, duplicates, revisions and authenticated feed visibility. Stop on failures and retain history. No service key in the desktop. The isolated rehearsal uses the dispatcher path. Recheck direct ingestion compatibility before running on hosted data.
5. Scheduling requires separate consent. Use only one worker path. Existing disabled crontab.example and operations.mjs --once support centrally leased work, source intervals (120 minutes in rehearsal), validators, versioned digests, shared feed epoch, source health, 90-second leases and two default retries. Observe failures before resuming. Disable dispatch and stop worker on incidents. Preserve evidence and correct forward. Ask endpoint deployment and provider funding remain outside this change.

## Real retrieval in disposable Postgres

Run node --experimental-strip-types scripts/intel/rehearse.mjs. The existing ten migrations ran against PGlite with local auth stubs. Eight real public Steam Community announcement responses at 01:40 UTC were processed through local admin review, ops_claim, existing retrieval, and ops_complete. No sample articles entered APX. All eight jobs finished. Each added 20 distinct announcements with zero duplicates in the clean database.

| Game | Eligible under feed state and scope filters | Patch notes tag |
|---|---:|---:|
| Siege |14|0|
| Call of Duty |13|0|
| CS2 |20|0|
| Apex Legends |19|0|
| Dota 2 |18|6|
| Marvel Rivals |14|7|
| Overwatch 2 |17|0|
| PUBG |20|1|
| Total |135|14|

160 additions, 25 outside the feed filters. These are source announcements, without independent validation of every statement. Categories are deterministic title matches. Retained source URL, game and source identity, publication and retrieval times, scope and content digest through existing schema. Version and publisher detail depend on available evidence. Steam coverage is limited to the latest 20 per title. Valorant and Fortnite have no approved automated Steam route here. No historical backfill or new verified stats or competition data. Both rehearsals used fresh databases. Hosted additions zero.

## Desktop recovery and verification

| View | Local behavior | Live acceptance |
|---|---|---|
| For You | Requires personalization inputs, deterministic ranking | Blocked |
| All Intel | Verified feeds independent of profile failure | Blocked |
| Patch Notes | Existing category and scope gates | Blocked |
| Game News | Existing exclusions and search | Blocked |
| Saved | Account-bound join, no stale fallback | Blocked |
| Settings | Sanitized table/status/code details and retry, writes paused on incomplete inputs | Blocked |
| Meta Watch | Separate source dependencies and release gate | Restricted |
| Competitive | Separate source dependencies and release gate | Restricted |
| Ask Intel | Independent release gate and budget controls | Restricted, endpoint preflight 404 |

Refresh bypasses current cached pages. Bounded user-scoped memory can show previously verified headlines for transient failures within five minutes, labeled by check time. No persistence across account changes. Freshness invalidation and resource suspension can clear it. No fallback for schema or permission denials. No AI required for ordinary ingestion or browsing. No production feature flags changed.

After migration, test two authorized accounts in the actual desktop. Check all destinations, official links, filter and search, save/restart/unsave, independent preferences and deterministic following, refresh and recovery. Verify denied writes and account isolation. These tests remain open. No signed-in success claimed.

## Local validation

475/475 regressions including three recovery tests. Separate database subset 12/12. Desktop, frontend and Ask handler TypeScript passed. Frontend production and Electron bundle builds passed. Isolated Electron Library interactions and Intel evidence, personalization, Meta, Competitive, Ask and ecosystem fixtures passed. Fixture results do not establish live access. Paid AI calls and spend zero. Public HTTP checks and local computation only, no hosted billing estimate.
