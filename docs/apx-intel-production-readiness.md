# APX Intel · INT-009 release decision

17 December 2026 · recovered SSD baseline 5426d1a · **Hold public release**. The local checkpoint covers defensive changes and repeatable checks. It does not authorize rollout.

## Capability inventory

|Stage and implementation examined|Classification|Evidence and boundary|
|---|---|---|
|001 provider, feed, IntelPage, registry|Implemented and validated locally|Steam identity, URL, publication metadata, duplicate and conditional retrieval fixtures. External data blocked pending rights.|
|002 processor, patch, PatchPanel|Implemented and validated locally|Deterministic extraction, bounded numeric claims, review and publication controls. Independent gateway verification simulated.|
|002A integrity and history|Partially implemented|Exact source spans and chronology enforced. Reversions tagged and quarantined as disputed. Announced, scheduled, proposed, testing and live are distinct. Mixed versions, conflicting claims and ambiguous evidence require review. Linguistic matching cannot establish release status universally.|
|003 personal, PersonalHome, PersonalSettings|Implemented and validated locally|Ranking, saved settings, delivery preferences, article receipts and briefing periods tested. Background delivery unavailable.|
|004 MetaWatch, MetaViews, meta-provider|Partially implemented|Reviewed snapshot views, periods, chart suspension and fixture comparisons. Current licensed coverage blocked.|
|005 Competitive, CompetitionViews, competitive|Partially implemented|Staged records, schedule and spoiler fixtures. No authorized live scoring or verified pro coverage.|
|006 AskIntel, askStream, edge index and engine|Simulated|Read-only evidence selection, source validation, refusal, cancellation, bounded history, stream parsing and usage controls. Live Ask adapter unavailable.|
|007 Ecosystem, ecosystemReaders, deviceEvidence, widgets|Partially implemented|Local Rig receipts and comparisons, Studio metadata, library associations, Teams membership, progression and Home interfaces. Device, user and team fixtures only. Gameplay Analysis unavailable until real records exist.|
|008 operations, release controls and admin panel|Implemented but unvalidated on host|One-shot dispatcher, health, private windows, retry, cache, shutdown and budget fixtures. Hosted locks, service availability, billing and multi-session recovery blocked.|

## Coverage and integrity

[Complete game matrix, owners, restriction notes, polling intervals and all 32 URLs](apx-intel-source-audit.md). All 15 games checked in a disposable clean install. Zero sources enabled. Rebuild with node scripts/intel/readiness.mjs. HTTPS and Steam app mapping are checked statically. A configured interval does not establish a provider quota.

|Game|Official announcements and patches|Statistics|Competition|Pro / live|
|---|---|---|---|---|
|Siege|[Ubisoft news](https://www.ubisoft.com/en-us/game/rainbow-six/siege/news-updates) and conditional Steam|Historical designer notes only|Ubisoft review|Unavailable|
|CS2|[Valve updates](https://www.counter-strike.net/news/updates) and conditional Steam|FACEIT registration|ESL review|Unavailable|
|Valorant|[Riot updates](https://playvalorant.com/en-us/news/game-updates/) reference|Riot approval required|VCT review|Unavailable|
|Dota 2|[Valve news](https://www.dota2.com/news) and conditional Steam|OpenDota registration|TI reference and restricted export|Unavailable|

The four linked publisher pages returned page metadata in public web checks. Dynamic shells are insufficient for extraction. No live verification of every endpoint, signed ownership, permission, publication timestamps, versions, platform coverage, freshness or rate limits. Before enabling each source archive permission, actual endpoint and quota, validate representative dated responses, verify platform and version with a reviewer and replay a correction. A changed digest creates new evidence. Same-article revisions and cross-post supersession are covered by disposable tests. Historical posts must not silently become current claims.

## Security and privacy

- High release risk addressed locally. The Ask edge now requires explicit INTEL_ASK enablement after identity validation, even when database defaults allow simulation. Service credentials stay server-side. Requests use fixed backend paths, redirect refusal, abort and time limits. The model selects evidence indices only. It has no filesystem, configuration or team actions. Persistence and metering remain application operations.
- High integrity risk addressed locally. Reverted, disputed, future-dated and unsupported official answers are withheld. Exact version checks replace loose matching. Patch citations require a matching body span, digest and chronology. Injection filters cover additional instruction patterns and directional controls. Adversarial tests repeated false Siege 1.5x claims, copied rumors, fabricated quotes, incorrect numbers, test-server ambiguity, malicious text, corrections, contradictions and unsupported advice. Human review is still required.
- High verification gap. Clean database tests use stand-in identities and staff functions. Production authentication, actual team membership revocation, cross-tenant isolation, ingress flooding limits, external gateway trust, credentials and log redaction need independent review. Block external traffic until passed. No confirmed unresolved critical finding in tested paths. Absence of findings is not security certification.
- Medium residual risk. React text rendering and limited inline formatting avoid raw HTML. HTTPS link filtering rejects embedded credentials and unsafe schemes. It does not prove source authority. Verify destination lists and redirects before authorizing imports. No full browser penetration or assistive-technology audit.
- Account-specific chat remount prevents carrying private state between users. Storage changes, revocation, cancellation, visibility and owner checks bound local evidence. Persistent permissions remain on the device. Team filtering and corrections tested with fixtures. Verify two real accounts and teams, sign-out during reads, browser restart and stale caches before release.
- User guidance: Private context reads approved records locally. Chat sends the submitted question to APX. Temporary chat skips saved conversations. Usage records may remain. History defaults to 30 days with configurable retention. Deletion and expiry depend on successful database operations. No paid provider was contacted.

## Evaluation and validation

[Provider-independent cases](../scripts/intel/evaluation.json). Twelve simulated cases passed, with one supported answer matching its exact quote and URL and eleven unsupported or incompatible cases yielding no facts. This refusal-heavy sample cannot measure general model quality. Separate tests cover successful statistical answers, spoiler handling, citation mismatch, invalid selectors, fragmented streaming, cancellation and provider failure.

Live procedure requires written provider authorization, a numeric maximum spend and request cap, an isolated key, approved tariff, disabled retries and a kill switch. Expand each category with independently labeled positive and negative examples. Freeze source revisions and valid dates. Two reviewers score supported atomic facts / all asserted facts, valid supporting references / factual claims, required points answered / answerable points, and appropriate abstentions / unanswerable cases. Require 100% citation validity, zero invented facts or unauthorized disclosures, at least 95% completeness and 100% required abstention on the reviewed set. Require denominators and disagreement review. Stop before exceeding the reserved ceiling. Compare reservation, completion and actual invoice. No live model score exists.

Windows x64, Node 26.14.0, 16 logical processors. Final suite **400/400**, including 395 existing tests. Zero skipped, cancelled or failed. Desktop type-check, strict handler check with local runtime declarations, frontend production build and Electron bundle passed. Vite warned about chunks above 500 kB including LiveKit. Reproduction commands in [INT-008](apx-intel-automation-efficiency.md). Native edge runtime validation outstanding.

Ten ordered Intel migrations from 20270123 through 20270201 applied to disposable PGlite. Populated pre-operations upgrade retained an owner's preference and hid it from another identity. Authenticated-readable public tables checked for RLS. Nonstaff dispatcher control and raw job access denied. Existing tests cover private threads, deletion, foreign-key dependent fixtures, notifications and reservations. No production migration. Unverified against full hosted schema, real auth policies, production query plans, long-term index and retention growth or point-in-time recovery.

Interactive Electron fixtures passed evidence inspection, fresh and unavailable states, Competitive, Casual, Hybrid and Customize experiences, overrides, widget layouts, chart suspension, competition tabs, spoiler reveal, Ask composer, local permission revocation and cleanup. A development flag mismatch initially blocked private context and was fixed before rerun. Full signed-in keyboard, screen-reader, responsive navigation, error recovery, staff readiness display and preference persistence across devices still need manual acceptance. Fixture records must remain isolated.

[Component and synthetic samples](apx-intel-readiness-samples.json). Zero unexpected synthetic errors. 999 cache hits for 1,000 readers, one winner among 40 job contenders, five admissions and 35 denials among 40 budget contenders. Single PGlite backend. Expiry, duplicate handling, rate limits, retries, dead letters, correction handling, cancellation and shutdown exercised locally. No production capacity inference. Real database outages, independent workers and lost acknowledgements need staging fault tests.

Cost scaling tested with 100, 1,000, 10,000, 50,000 and 100,000 daily users, two 1,000-token conversations each and one synthetic unit per million tokens. Expected daily units 0.2, 2, 20, 100 and 200. Missing prices withheld. No currency or actual expense inferred. Test global, model, per-user and research limits again using approved pricing and compare cancelled, failed and completed usage to invoices.

## Physical measurements

[Signed-out desktop samples](apx-intel-desktop-samples.json) from node scripts/intel/desktop-readiness.mjs. No APX or Electron process observed before launch. Closed system CPU and memory were not sampled. Isolated profile, production renderer, remote renderer requests blocked, four 1.5-second samples per phase after settling. Inactive window 2.821–2.980% summed Electron CPU and 425.7–429.4 MiB summed working sets across five processes. Minimized 0.005–0.010% and 357.2–358.0 MiB across four. Zero observed blocked renderer attempts. Shared pages may be counted twice. External native processes, network bytes and GPU use unmeasured.

Feed, patch, chart, competition, stream and widgets were exercised separately in an isolated component window. No signed-in full-app comparison. Repeat with matched profiles, randomize condition order and collect process-tree, GPU, transfer, frame-time, dropped-frame and continuity records for Gaming Priority, Low Resource, gameplay, voice, recording, replay, Rig and combined activity. No performance or neutrality claim.

## Release gates

|Gate|Status|Required evidence|
|---|---|---|
|Critical security findings|Blocked|Independent hosted and credential review|
|High security findings|Blocked|Real tenant, team, ingress and revocation review|
|Hosted database|Not tested|Clean deployment and populated upgrade|
|Hosted concurrency|Not tested|Independent sessions and crash injection|
|Production source authorization|Blocked|Written scope and quota per provider|
|Live factual accuracy|Blocked|Authorized scored provider|
|Citation verification, local fixtures|Passed|Live citation validation separately blocked|
|Live provider billing|Blocked|Metered invoice reconciliation|
|Budget enforcement, local|Passed|Hosted races and actual provider costs pending|
|Privacy isolation, local|Passed|Hosted users and real device revocation pending|
|Physical gaming overhead|Not tested|Matched baselines|
|Protected workload continuity|Not tested|Voice, recording, replay and recovery evidence|
|Operational recovery|Blocked|Hosted failover, restore and rollback rehearsal|

## Activation and incident runbook

1. Keep accounts, databases, secrets and builds separate. VITE_INTEL_STAGE accepts development, internal, closed-beta or production. VITE_INTEL_FEATURES accepts comma-separated entries such as meta=experimental,competitive=disabled,ask=disabled,ecosystem=disabled,notifications=disabled. Experimental is limited to development and internal. Unknown stages, duplicate entries and omitted packaged features fail closed. Private context also needs Ask. Staff review remains available. UI flags do not grant data permissions.
2. Back up schema, policies, functions and data. Restore to isolated staging, apply ordered migrations and compare row counts, ownership, indexes and grants. Run two separate database clients against one due job and one remaining budget slot. Require a single winner, kill the worker before completion, expire the lease and verify replay without duplicate publication or charge. Simulate database loss, stale completion, shutdown and corrections. Verify backup recovery before enabling traffic.
3. Begin with reviewed read-only sources. Activate Meta and competition separately only after rights and quality approval. Keep external notifications off. Test quiet hours, spoilers, corrections and opt-out before enabling local reminders. For chat require INTEL_ASK=enabled plus database authorization, quotas and privacy review. Patch live gateways require existing INTEL_PATCH_LIVE authorization, independent reviewers and budget approval. Never put secrets in renderer settings.
4. Server-side INTEL_INGESTION=enabled gates ingestion and processing scripts. The dispatcher additionally needs INTEL_SCHEDULING=enabled, database dispatcher and lane permissions. These supersede earlier example commands. Keep direct workers separate. Use a trusted one-shot dry environment before any approved schedule. Monitor stale feeds, failures, queue age, lease churn, verification rejection, unusual access and budget consumption.
5. On incident stop invocations, disable dispatcher, Ask and live gateways, revoke affected credentials, quarantine suspect records and preserve redacted evidence. Review active leases and outstanding reservations. Roll back compatible app and worker versions, restore backups into isolation, reconcile revisions and usage before resuming. Require fresh sign-off.
6. For deletion verify identity, remove owned conversations and preferences, clear remembered local permissions on each device and check caches with a fresh session. Verify remaining audit and billing retention against approved policy, including backup expiry. Never delete other users' records or shared evidence to satisfy a personal request.

No remote push, deployment, subscription, paid processing, scheduler activation, public release or Game Library development.
