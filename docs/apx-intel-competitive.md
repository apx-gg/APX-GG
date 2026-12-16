# APX-INT-005 · Competitive Intelligence

## Readiness

Implemented locally in the recovered checkout. No production provider is enabled. No paid services, AI calls, deployment, publication, release or Ask Intel work. Verified entries will remain empty until an authorized source has been reviewed and imported. Live scores are unsupported.

## Coverage and source research

| Registry ID | Authority and scope | Access and limitations |
| --- | --- | --- |
| ubi | [Ubisoft Rainbow Six Esports](https://www.ubisoft.com/en-us/esports/rainbow-six/siege) | Official competition hub with schedules, events and standings. No automatic extraction or redistribution permission assumed. |
| esl | [ESL Pro Tour CS](https://pro.eslgaming.com/tour/cs/) | Organizer reference for ESL competitions only. No other CS2 organizer coverage implied. |
| riot | [VALORANT Esports](https://valorantesports.com/en-US/) | Publisher competition site. No use of undocumented endpoints or private account data. |
| valve | [Valve TI14](https://www.dota2.com/esports/ti14) | Publisher event archive only. No inference of a current schedule. |
| od | [OpenDota API specification](https://github.com/odota/core/blob/master/svc/api/spec.ts) and [professional match endpoint](https://api.opendota.com/api/proMatches) | Third-party delayed game records. Disposable research probe only. Publication blocked in SQL and UI. |

**Real ingestion** — A successful local probe staged 96 OpenDota records as pending in disposable PGlite. The adapter examines at most 100 entries, skips incomplete identities and missing timing or winner fields, and keeps the provider match ID. It normalizes epoch seconds to UTC. The game winner comes from radiant_win. Team kill counts are excluded from series scores. Official publication times remain null. The response is neither a live score feed nor proof of official tournament results. No record was approved, served to users or retained in the hosted database.

**Simulations** — All tests and Electron UI scenarios use synthetic data or empty responses. No real schedules, roster changes, standings, disciplinary decisions, official results, player statistics or professional Meta comparisons were verified for publication. Unregistered titles, independent team feeds, paid feeds, unlicensed datasets, artwork and live providers remain unsupported. No agreements or keys were obtained. Review each publisher's rights, usage, retention, attribution and refresh conditions before any operational import.

## Data and review

- The existing Intel games table anchors five disabled registry entries. A shared revision table stores Region, League, Organizer, Tournament, Stage, Team, Player, Roster, Match, Standing, Rule and Announcement documents. IDs are game-scoped, with lowercase kind prefixes such as team: followed by a stable slug. Keep the same key across renames. Link records using refs, including teams and players on roster and match records. Use public competitive handles only. Avoid private identities and personal contact information.
- See Entry and checkEntry in src/intel/competitive.ts for the exact schema. Supply a JSON array of at most 100 records under 1 MB. Each document needs key, kind, name, status, refs, url, published, excerpt and proof. Approved exports must use the registered HTTPS origin and path. Timestamps must be UTC ISO strings with seconds and Z. Omit unknown start or effective times. Use an authorized structured excerpt up to 600 characters. Every factual field needs a proof entry containing its exact value within that excerpt. Reference keys also require proof. Operational keys and revision pointers are separate. Do not manufacture excerpts for incompatible formats.
- Structural checks do not authenticate a copied passage, prove semantic support, or replace human verification. Staff must inspect the original, timestamps, scope, applicability, identity and rights, record a note and approve. The competitive path uses separate structured gates from the patch-specific INT-002A parser. No automated verification of remote source text or cryptographic publisher signature is claimed. The server service role is trusted. Unverified claims, free-form rumors and tentative roster reports are outside the publication workflow.
- Use replaces with the approved record UUID for an explicit revision. Approval atomically supersedes the previous version. Divergent schedules, statuses or results for the same key without a replacement pointer go to conflict review. Withdraw the unsupported version before approving a resolution. Superseded records remain inspectable in profiles. Matching team or player names under another active ID are blocked. Withdraw the duplicate and resubmit with canonical references. There is no automated alias merge, fuzzy identity resolution or cross-key contradiction detector.
- Official releases may specify team, roster, role, statistics, region, tournament, maps, format, position, score, result, version, change, effective, rule, details, major and an approved Meta batch ID. Record the roster as explicitly published. APX does not infer today's lineup from transfers. Rule panels mark competitive scope and missing applicability. Broadcast URLs are restricted to HTTPS on the source host, YouTube or Twitch and require staff verification.
- Professional Meta uses approved, fresh, game-matched professional observations linked to a named tournament. Grouping separates tournaments and preserves Meta Watch's source, method, bracket, map, window, version, sample and uncertainty checks. Staff must verify the tournament link. No ranked results, generated tiers or strategy extrapolation.

## Experience and resource behavior

Open Intel → Competitive. Overview ranks by follows and INT-003 preferences, including competitive interest and casual major-event highlights. Schedule uses the local timezone with undated entries last. Matches, Teams, Players, Standings and Competitive updates expose the relevant evidence. Profiles link related records and historical revisions. Following manages per-game subscriptions and reminders. Filters, overview ranking and calendar ordering apply to the current 30-record page. Paging is by retrieval time. The calendar is not a global chronological index. The first six linked Meta batches per page are eligible for analysis.

Results are hidden by default with explicit reveal. Spoiler protection is a presentation control, not a security boundary. Free text, future participants and event names require editorial spoiler review. Reminders are optional, private, deduplicated per account, revision and category. Enable In Intel with reminder and either Competitive announcements or All followed game updates. Upcoming requires a followed team within 24 hours. Other categories use a seven-day publication window. Eligibility is evaluated on the first page in view, at most five candidates per pass. DND, protected activity and gameplay suppress delivery. Revisit after deferral. No background push, wake timer or guaranteed delivery.

Six widgets expose compact, standard and expanded sizes through CompetitiveSnapshot. GameIntelligence accepts an optional matching game snapshot on its Competitive channel. No homepage redesign. Shared server data, bounded queries, indexed history, abortable reads, visibility cleanup and the existing Intel refresh signal avoid a new collector on the desktop. No physical resource or production load measurement was made.

## Deployment requirements

1. After separate authorization, apply the Intel migrations in sequence through 20270129000000_intel_competitive.sql. Verify real Supabase roles, admin function, RLS, epoch delivery, profile filtering and preference upserts in staging. No hosted migration was run.
2. Once rights are documented, staff can enable a source and configure the import cooldown in Competitive administration. Default 24 hours, range 6–720 hours. Cooldown also bounds source freshness. Stale records carry warnings and do not generate reminders.
3. A trusted server operator can run `node --experimental-strip-types scripts/intel/competitive.mjs <source-id> <authorized-file.json>` with server-only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Imports are one-shot. No hosted scheduler, automatic publisher scraping or production OpenDota adapter is enabled. Check ingestion logs and pending records before review.
4. The separate `node --experimental-strip-types scripts/intel/competitive.mjs --probe` makes a real network request and uses only a disposable database. Respect provider limits and terms. Counts can change.

## Validation

- `node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs` passed 373/373, including the previous 366 and seven new grouped tests. Zero failed, skipped or cancelled. Coverage includes origin and hostile input rejection, missing evidence, unknown starts, DST, roster events, statuses, spoilers, preference ordering, professional separation, stream cleanup, duplicate identity handling, corrections, conflicts, private receipts and SQL role isolation.
- `npm run desktop:check`, `npm run build`, `node scripts/build-electron.mjs` and tracked whitespace checks passed. Vite warned about large chunks including LiveKit at 583.51 kB.
- `node scripts/intel/validate-evidence.mjs` passed existing Intel and Meta checks, 18 competitive widget variants, spoiler reveal, eight workspace tabs with empty responses and unmount. Staff workflows and populated profiles still need end-to-end hosted validation. No live match delivery was tested.
