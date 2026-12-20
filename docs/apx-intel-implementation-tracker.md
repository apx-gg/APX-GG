# APX Intel implementation tracker

## APX-INT-UI-001 · Editorial desktop

[Redesign and validation](apx-intel-editorial-redesign.md). Compact feed, article reader, source details, personalized sections and followed games. Previous INT-010 ingestion is now confirmed with eight Steam feeds, 160 imported and 135 eligible. 478/478 tests, production bundles and 30 offline captures passed. Signed-in redesign acceptance pending.

## APX-INT-010 · Production schema restored, source reviews pending

[Live integration report](apx-intel-live-integration.md). Ten migrations committed atomically. All 38 tables now require authentication. Isolated migration rehearsal ingested 160 real announcements, 135 feed-eligible. Scoped recovery and troubleshooting implemented. 475/475 tests and builds passed. User approved proceeding without a restore point. Live seed awaits APX staff source reviews. Signed-in acceptance outstanding.

## APX-INT-001 · 14 December 2026 · Local foundation validated

Deployment pending. No hosted migration, server schedule, release, desktop installation or paid service was initiated. The existing installed beta predates this change.

### Audit and architecture

The existing sidebar, home link, tour and route title already targeted /intel. The route rendered SectionPlaceholder. The sample IntelBrief library is demonstration data. Neither that data nor My Rig's executable discovery is an ingestion source. Intel reuses the APX game IDs, profile_games, onboarding answers, authenticated Supabase client, admin/developer role check, layout and appearance preferences. New IDs live in the registry. Additional games using supported methods require only reviewed database records. Brand or franchise entries do not guarantee coverage for every edition or platform.

|Boundary|Implementation and status|
|---|---|
|Registry and verification|intel_games, intel_sources, intel_reviews. Aliases, ownership, platforms, website, optional competitive links, per-source status, policy, health and limitations. All sources initially unverified and disabled.|
|Scheduling and retrieval|scripts/intel/ingest.mjs is a server-only one-shot worker. scripts/intel/crontab.example provides the ten-minute trigger. No app process required.|
|Extraction and normalization|scripts/intel/provider.mjs validates the Steam app, announcement feed, URL and ID, title and publication date. Preserves absent dates as null. No arbitrary URL fetch, redirects, HTML execution, media loading or article-body storage.|
|Storage and deduplication|One shared record per source and provider ID with a game/URL uniqueness guard. SHA-256 over normalized metadata and body detects edits. Revision snapshots retain attribution and hash, not body text. Same-batch identical items collapse before database duplicate counters. Conflicting copies reject the batch. Cross-publisher semantic matching is unsupported.|
|Feed and preferences|Lazy React workspace and src/intel/feed.ts. Six active tabs. Title search, tag and game filters, private saves, profile defaults and explicit overrides. For You ranks 24-item chronological pages by overlapping competitive, casual and creator interests. Hybrid uses their union. No selected games defaults to all unless explicitly cleared.|
|Administration|Existing feedback administrator check uses app metadata. Server-enforced source approval, enablement, interval and refresh queue. Job and revision pages show 50 records. Adding endpoints or changing adapter identities requires trusted registry maintenance.|
|Future processing|Notification preference table defaults off. Inactive notification and interpretation contracts only. No model, outbound notification delivery, Meta Watch or Ask Intel. Never pass source text as privileged instructions.|

### Official coverage

The supported adapter uses Valve's [ISteamNews GetNewsForApp](https://partner.steamgames.com/doc/webapi/ISteamNews) and only the steam_community_announcements feed. Check [Steam Web API terms](https://steamcommunity.com/dev/terms) and publisher permissions before enabling scheduled use. Official pages below are links for human review. An HTTP response alone does not establish licensing or authoritative coverage.

|Game and official reference|APX ID|Steam app|Temporary inserts|
|---|---|---|---|
|[Rainbow Six Siege](https://www.ubisoft.com/en-us/game/rainbow-six/siege/news-updates)|siege|359550|20|
|[Counter-Strike 2](https://www.counter-strike.net/news/updates)|cs2|730|20|
|[Valorant](https://playvalorant.com/en-us/news/game-updates/)|valorant|Link only|No adapter|
|[Call of Duty](https://www.callofduty.com/patchnotes)|call_of_duty|1938090|20|
|[Apex Legends](https://www.ea.com/games/apex-legends/apex-legends/news)|apex|1172470|20|
|[Fortnite](https://www.fortnite.com/news)|fortnite|Link only|No adapter|
|[League of Legends](https://www.leagueoflegends.com/en-us/news/tags/patch-notes/)|league_of_legends|Link only|No adapter|
|[Overwatch](https://overwatch.blizzard.com/en-us/news/patch-notes/)|overwatch2|2357570|20|
|[Rocket League](https://www.rocketleague.com/en/news/)|rocket_league|Link only|No adapter|
|[Marvel Rivals](https://www.marvelrivals.com/news/)|marvel_rivals|2767030|20|
|[Dota 2](https://www.dota2.com/news)|dota2|570|20|
|[PUBG: Battlegrounds](https://pubg.com/en/news)|pubg|578080|20|
|[Battlefield](https://www.ea.com/games/battlefield)|battlefield|Link only|No adapter|
|[Minecraft](https://www.minecraft.net/en-us/article)|minecraft|Link only|No adapter|
|[Escape from Tarkov](https://www.escapefromtarkov.com/news)|tarkov|Link only|No adapter|

The local live check read eight feeds and wrote 160 articles, zero failed jobs and zero existing duplicates to a disposable PGlite database. It explicitly enabled those mappings only in memory. No rows were retained. A sampled CS2 announcement redirected to a Steam community announcement. Other destination links were not individually tested. Fortnite and Rocket League returned 403 to the local automated page check. No bypass attempted. Minecraft redirected to its article index. Reference-only links are never scraped. No general HTML, RSS, Atom, server-status or separate esports adapter was verified. Competitive links for [Valorant](https://valorantesports.com/) and [League](https://lolesports.com/) are registry references only.

Only the latest 20 Steam announcements are requested. High-volume periods and old edits can be missed. Dates are publisher-provided. Category tags are deterministic title heuristics across twelve categories, so coverage and accuracy vary. A revision is not necessarily a correction. Corrected, outdated and unverified article states require a trusted editorial decision. Revoking source verification hides articles, while disabling collection preserves history with paused status. Availability and freshness refer to retrieval, not server uptime or factual accuracy.

### Deployment runbook for an authorized rollout

1. Review supabase/migrations/20270123000000_apx_intel.sql after existing auth, feedback and onboarding migrations. Test first with staging Supabase accounts, including a nonstaff JWT. Verify PostgREST relationships for saved articles, nested RLS, filters, admin RPCs and disabled sources. Check project request limits. No anonymous feed access.
2. Install locked dependencies on a trusted Node 22.18+ server. Supply SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY only through protected scheduler environment variables. Never use VITE variables, client builds, logs or source control for the service secret.
3. Review game mapping, platform scope, provenance and provider terms in Administration. Approve and enable one source. Run node scripts/intel/ingest.mjs and inspect jobs and article attribution. Enable further sources after review. Schedule using scripts/intel/crontab.example with an absolute Node path and the correct working directory. A manual refresh queues the next eligible server cycle. Client Refresh only rereads stored data.
4. Monitor failures and provider quotas. Default refresh 120 minutes, configurable from 30 to 10,080 minutes. At most ten sources are claimed per batch. Minimum five minutes between attempts. Five-minute leases, advisory locking and unique open jobs prevent concurrent ownership. Each request has a 12-second timeout and 1 MiB decoded limit. Conditional validators are reused when supplied. Failure backoff starts at five minutes and doubles up to 1,280 minutes, honoring a longer Retry-After. Expired claims are marked failed on the next cycle. Storage and retrieval failures are isolated. Review retention of jobs and revisions as volume grows.
5. To stop, disable sources and remove the scheduler. Revoke verification for disputed mappings. Preserve historical records for review. No desktop polling, AI charges or per-user provider fetches. The client caches eight pages for up to one minute, aborts reads on departure and limits catalog loading to 500 games, 1,000 sources and 100 categories. Larger registries need catalog paging.

### Validation

- node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs passed 319/319, including the existing 312 and seven Intel tests. Zero skipped, cancelled or failed.
- tests/intel-db.test.mjs runs the actual migration with disposable PostgreSQL through PGlite and stubbed auth functions. Verifies grants, user isolation, staff-only actions, leases, atomic rollback, duplicates, revisions, retry timing and revocation. tests/intel.test.mjs covers provider validation, normalization, hostile content, cleanup, conditional requests, failures, identity, ranking and freshness.
- node scripts/intel/validate-live.mjs is an optional live network test, separate from deterministic regressions. It uses no hosted credentials. Repeat only within provider allowances.
- npm run desktop:check, npm run build, node scripts/build-electron.mjs and git diff --check passed. Intel lazy chunk 13.01 kB, 4.64 kB gzip. Existing 583.51 kB LiveKit warning remains.
- Outstanding checks include signed-in UI interaction on a staging database, real hosted JWT policies and scheduler operations, sustained rate-limit behavior, content rights review and accessibility on multiple screen sizes. No production ingestion claim.

## APX-INT-002 · 2026-12-15 · Patch Intelligence

[Implementation report and deployment checklist](apx-intel-patch-intelligence.md). Revision-scoped private evidence, deterministic extraction, constrained provider and independent verification contracts, cost controls, manual publication, reader details and staff review added. 329/329 tests passed including all 319 previous tests. Desktop type-check and both builds passed. Local database and simulated providers only. Processing and live permissions default off. Hosted migrations, schedulers, signed-in validation, seven additional source adapters and live AI validation remain pending. No deployment or release.

## APX-INT-002A · 2026-12-15 · Source integrity audit

[Requirements, adversarial results and rollout prerequisites](apx-intel-source-integrity.md). Reused the Intel pipeline and added reviewed source bindings, revision-specific citations, evidence inspection, release scope, dispute and correction controls, and publication and notification eligibility checks. All 329 prior tests and ten new tests passed across eleven scenarios. Isolated Electron evidence fixture, desktop check, frontend and Electron builds passed. Scope, contradiction and malicious-input detection remain bounded. Hosted validation and live model accuracy are pending. No deployment, paid AI, publication or release.

## APX-INT-003 · 2026-12-15 · Personalized Intelligence Engine

[Implementation, limits and validation](apx-intel-personalization.md). Added private per-game profiles, deterministic ranking with explanations, customizable For You sections, local-day briefings, cited personal perspectives, three reading depths, explicit feedback, resource-aware in-app reminders and revision invalidation. 348/348 regression tests passed, preserving all 339 baseline cases. Desktop check, frontend production build, Electron bundle and isolated UI fixture passed. Delivery is in Intel only. Hosted account, Realtime, source coverage and protected workload checks remain pending. No paid AI, deployment, publication or release.

## APX-INT-003 · 2026-12-15 · Experience presets and shared Intel views

[Revised Personalized Intelligence implementation report](apx-intel-personalized-engine.md). Extended the existing engine with four experience presets and optional creator interests, editorial For You layout, source health warnings, major-only briefings, detailed revision metadata, configurable gameplay deferral, six widget selectors in three layouts and canonical game views. 356/356 tests passed, including the prior 348. Desktop check, both builds, isolated database access, Electron preference/widget checks and My Rig navigation passed. Signed-in hosted validation and physical gameplay tests remain pending. No paid AI, deployment or release.

## APX-INT-004 · Meta Watch

Implemented locally with a disabled source registry, server staging and staff reviews, correction history, statistical comparisons, verified patch associations, personalized Intel views, foreground reminders and reusable widgets. [Coverage, workflow and limitations](apx-intel-meta-watch.md).

The full suite passed 366/366 including the 356-test baseline. Desktop check, frontend and Electron builds and Electron fixture checks passed. A real OpenDota read staged 384 count fields across 128 heroes in a disposable database. No comparable live trends established. Siege, CS2 and VALORANT still require authorized statistical datasets. Hosted migration, live association and delivery validation remain pending. No deployment or paid services.

## APX-INT-005 · Competitive Intelligence

Local implementation includes eight Intel views, game-scoped follows, spoiler controls, optional in-view reminders, linked professional Meta Watch observations, reviewed revisions, source administration and six reusable widgets. [Report and deployment requirements](apx-intel-competitive.md).

Validation passed 373/373 regressions, desktop type-check, production frontend build, Electron bundle and interactive fixture checks. A real OpenDota probe staged 96 delayed game records in disposable storage only. No production sources or live scores enabled. Rights clearance, hosted migration, authorized exports and populated end-to-end validation remain pending. No paid services, publication or INT-006 work.

## APX-INT-006 · Ask Intel

Implemented locally with a simulation-only Edge Function, bounded Intel retrieval, in-app citations, Quick, Detailed and Research modes, private history, temporary sessions, contextual entry points, reusable widgets and aggregate administration. [Implementation report, limits and validation](apx-intel-ask.md).

381/381 regression tests passed, preserving the previous 373. Desktop type-check, frontend build, Electron bundle, local handler type-check and interactive Electron fixtures passed. PGlite and simulated transport exercised account isolation, reservations and adversarial inputs. Hosted operation, native Deno packaging and live model accuracy remain unvalidated. No paid processing, INT-007, deployment or release.

## APX-INT-007 · Ecosystem Intelligence

Added a private, deterministic Ask Intel workspace with scoped permissions, explicit device record selection, bounded account lookups, session comparisons, manual associations, briefings and five reusable widgets. [Integration status and validation report](apx-intel-ecosystem.md).

390/390 regression tests passed including the 381-test baseline. Desktop and handler type-checks, production frontend and Electron builds, local isolation and interactive checks passed. Gameplay Analysis remains unavailable because the existing records are samples. Hosted permissions and physical validation are pending. No paid AI, INT-008, deployment or release.

## APX-INT-008 · Automation, efficiency and operational intelligence

Saved locally on 2026-12-17. Added opt-in job orchestration, source health, staff Operations, caching, briefing windows, budget controls and offline validation. 395/395 tests passed including the 390-test baseline. Desktop and handler checks, frontend and Electron builds, isolated UI and synthetic exercises passed. Hosted concurrency, provider billing and full-app workload validation remain open. [Report and staging prerequisites](apx-intel-automation-efficiency.md). No hosted activation or release.

## APX-INT-009 · Production readiness, security and release validation

2026-12-17 · Local validation passed, public release held. 400/400 tests including the 395-test baseline. Desktop and handler checks, production frontend and Electron builds, disposable upgrade, interactive fixtures and synthetic validation passed. Signed-out desktop measurements recorded. Hosted security and recovery, permissions, provider accuracy and billing, signed-in workloads and gaming validation remain blocked or untested. [Release decision and runbook](apx-intel-production-readiness.md) · [Source matrix](apx-intel-source-audit.md). No activation or publication.
