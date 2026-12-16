# APX-INT-004 · Meta Watch

## Readiness

Local implementation and fixture validation complete. Hosted migration, publication, scheduled collection, vendor access and live trends remain pending. All four source registrations start disabled. No paid AI, paid data service, game launcher or desktop collection worker was activated.

## Source register and actual coverage

Intervals are APX minimum intervals between successful imports and also freshness limits. They do not describe guaranteed publisher schedules.

| Game and owner | Evidence and access | Local result | Interval |
| --- | --- | --- | --- |
| Siege · [Ubisoft Designer’s Notes](https://www.ubisoft.com/en-us/game/rainbow-six/siege/news-updates/7bfYr7UJrJwiEp7zpQa0dd/y9s42-designers-notes) | Official balancing report. Presence conditions selection on an operator being available. Site-aggregated win delta uses percentage points. | Reference only. No chart digitization, redistribution approval or exact operator history. | 90 days |
| CS2 · [FACEIT](https://docs.faceit.com/docs/data-api/data/) | Competition-specific match data requires API credentials and terms review. [Steamworks statistics](https://partner.steamgames.com/doc/webapi/ISteamUserStats) did not establish a suitable game-wide competitive population. | No authorized match export or tournament feed. | 7 days |
| VALORANT · [Riot Games](https://developer.riotgames.com/docs/valorant) | Production approval and policy review required. Aggregate statistics only. No player account access. | No approved dataset. | 7 days |
| Dota 2 · [OpenDota API specification](https://github.com/odota/core/blob/master/svc/api/spec.ts) | Public [heroStats endpoint](https://api.opendota.com/api/heroStats). Public access does not establish redistribution rights. | One real read staged 384 count fields for 128 heroes in disposable local PostgreSQL via PGlite. Zero missing count fields. Pending review only. | 24 hours |

OpenDota provided professional pick, win and ban counts. Exact collection dates, game version, map, region, platform, bracket and match denominator were unavailable. No rates, inferred sample sizes or trends were published. No other title has a registered statistical source. No official tournament or licensed bulk dataset was activated.

## Workflow

1. After separate deployment approval, apply the Intel migrations in order through 20270128000000_intel_meta.sql. Staff should review rights, authority and methodology under Intel → Administration → Statistical source administration before enabling any source.
2. The trusted server command `node --experimental-strip-types scripts/intel/meta-ingest.mjs <source-id> <file.json>` accepts a rights-cleared export with url, data and optional replaces (approved batch ID). Use the server's SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY only. Only opendota supports omitting the file for a network read. No cron job is installed. The client reads shared stored snapshots. Source leases, cooldowns, content hashes, HTTP size and time limits bound collection.
3. Use the Data and Point definitions in src/intel/meta.ts. Each batch covers one population, UTC date range with exclusive end, play type, map, region, bracket, platform, version, method and limitations. Unknown fields are null. Supply an all-map scope only if explicitly documented. Record exact entity, kind, roles, metric, definition, value, denominator and optional 99% margin in percentage points. The import time is the server retrieval timestamp for a file. Preserve original export provenance in methodology. Source origin is checked, while staff must verify the exact URL, numerical transcription, terms and effective sample independence.
4. Staff inspect pending snapshots, record a review note and approve or withdraw. An approved replacement atomically supersedes its predecessor. Disabled sources and unapproved rows are hidden from ordinary accounts. Historical revisions stay available to reviewers. Source and batch review logs are restricted. Service credentials remain outside Electron.
5. For patch impact, staff must confirm the actual effective date equals the start of the post-change window. Associate the approved snapshot with an article, revision, one-based claim number, entity and previous version. The read path checks current live, cited balance claims with a single platform and matching version. Associations can be removed. No change date is inferred from publication. A correlated difference cannot establish causality.

## Interpretation and boundaries

- Siege supports attackers, defenders, weapons and maps. CS2 supports teams, weapons and maps. VALORANT supports agents, weapons and maps. Dota supports heroes and maps. Presence and win delta are restricted to Siege operators. Ranked, professional and public scopes remain separate.
- Meta Watch reads six snapshots per page with at most 500 points each. Filters and historical analysis operate within the loaded page. A page boundary or narrow filter can leave insufficient history. Charts show period ends, signed delta or full rate scales, original counts and gaps. Raw comparisons show observations only.
- Trend windows must be adjacent, equally long and match provider, definitions, entity, game, version, platform, map, region, bracket, play type and methodology. Only explicitly linked patch comparisons permit version changes. Missing values, unknown sample sizes, counts, stale latest observations and fewer than 1,000 samples per window cannot establish a trend.
- APX uses a conservative screening heuristic. Each margin is at least 129 divided by the square root of sample size in percentage points. Larger provider margins prevail. Win delta requires a supplied margin. This approximation assumes independent binary trials and cannot correct biased or clustered samples. Changes must exceed 2 points plus both margins. Stable requires the entire uncertainty range within ±2 points. Two consecutive qualifying selection increases indicate emerging usage. A lower bound of 50% indicates high selection or frequent bans. Recently adjusted covers seven days. These are transparent product thresholds, without tier rankings or causal conclusions.
- INT-003 preferences order games and observations. Roles, equipment, favorites, competitive interests and platforms influence relevance. Raw values and limitations remain unchanged. The same detail view serves casual and competitive users. Five reusable widgets offer three sizes through MetaSnapshot for Home and Game Library use. Only Intel is mounted here.
- Optional reminders appear while viewing the first page of a followed game. Enable reminders in Intel settings and choose All followed game updates or Competitive announcements (professional data only). Delivery checks platform, freshness, gameplay, DND, protected activity and visibility. Receipts deduplicate per account, batch and category. A deferred reminder requires a later eligible view. No system push, background delivery or permanent queue. Structured evidence carries source and record identifiers for future use. No AI interpretation runs.
- Resource cleanup uses abortable queries, visibility listener teardown, hidden chart suspension and bounded rendering. No physical overhead measurement or production concurrency test was performed.

## Validation

- Full Node regression suite passed 366/366 with zero skipped, cancelled or failed. The 356 prior tests and ten new Meta tests ran together. Local fixtures cover malformed and malicious payloads, missing values, units, trends, comparability, uncertainty, patch checks, ranking, charts, provider cleanup, database permissions, correction replacement and receipt isolation.
- Desktop type-check, frontend production build, Electron bundle and Git whitespace check passed. Vite flagged the 583.51 kB LiveKit chunk.
- Electron evidence harness passed existing flows and 15 synthetic Meta widget variants, character comparison, graph suspension and unmount. Synthetic figures are test inputs only. No live account, successful production patch association, multi-period provider history, hosted notification delivery or real gameplay trend was validated.
- To reproduce offline, run `node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs`, `npm run desktop:check`, `npm run build`, `node scripts/build-electron.mjs` and `node scripts/intel/validate-evidence.mjs`. The separate `node --experimental-strip-types scripts/intel/meta-local.mjs --live` makes a real public request and stages it only in memory. Respect source terms and cadence.
