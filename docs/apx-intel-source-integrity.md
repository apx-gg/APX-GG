# APX-INT-002A · Source integrity audit

15 December 2026 · Local validation only

The audit found that INT-002 verified text during processing but did not require a claim citation at database publication. A verified source label could also be mistaken for proof of live deployment. The existing provider, extraction, verification, queue, revision, staff and reader paths now share those checks. No second processing service was added.

## Requirement assessment

|Requirement|Status|Evidence and boundary|
|---|---|---|
|Mandatory claim citations|Implemented|Each publishable claim binds the game, provider, article, revision, digest, source URL, status, timestamps, quote and text position. Legacy reports need review.|
|Clickable inline references|Implemented|Numbered disclosures accompany the summary, breakdown, issues and APX perspectives.|
|In-app evidence inspection|Implemented|Opening a disclosure shows the cited source excerpt and metadata locally. The original link is separate. Full raw text stays staff-only.|
|Verified authority registry|Implemented|An authorized reviewer binds a Steam source to a specific endpoint, game, app ID, name and review record. Changed mappings fail closed. This records human verification and cannot prove publisher authorship independently.|
|Publication and retrieval times|Implemented|Citations preserve the source publication time when present and APX retrieval time. No fabricated date. Existing initial queue eligibility still requires a publication time.|
|Version and platform applicability|Partially implemented|Explicit English version markers and platform mentions are shown. Mentions do not establish applicability to every platform. Multiple versions require review. No inferred platform list.|
|Live, announced, scheduled, testing, proposed, disputed and unconfirmed|Partially implemented|Seven labels are supported. Conservative article-level wording rules prioritize testing over live. Scope is inherited by claims. Mixed-platform rollouts, nuanced wording and translations require editorial review. Confirmed live means an explicit source statement with staff review, not an independent game-server probe.|
|Rumors in news and notifications|Implemented|Unconfirmed and disputed items are excluded from the reader feed. Live-only notice eligibility requires a current cited publication. Source repetition has no voting weight. Detection is conservative, not a universal rumor detector.|
|Notification dispatch|Unsupported|No Intel notification sender is enabled. The service-only eligibility check is tested independently.|
|Contradictions|Partially implemented|Checks explicit directions, identical subjects with incompatible numbers, and opposing availability statements. Cross-post detection requires matching game, version, stage and platform list. Semantically equivalent paraphrases can require manual dispute marking.|
|Corrections and revisions|Implemented|Same-post revisions retire prior reports. Administrators can dispute an article or link a newer verified, explicitly labeled same-game correction. Decisions require a note and are audited. Cross-post matching requires human review.|
|Facts versus analysis|Implemented|Official excerpts, APX assessments and potential gameplay implications are distinct. Non-live reports do not receive live practice suggestions.|
|Unsupported publication blocking|Implemented|The server rechecks trusted source health and body hash, revision, quote spans and citation metadata. Claims and analysis are frozen across verification and staff publication. Providers can only return validated references and verdicts. These controls assume trusted server code and database administrators.|
|Embedded malicious instructions|Partially implemented|Suspicious content is quarantined before provider access. Input remains untrusted. The response contract rejects model-authored prose, extra fields and unapproved references. No general claim of prompt injection immunity.|
|Signed-in hosted UI, live sources through the new gate and model accuracy|Pending live validation|No hosted migrations, production provider calls or signed-in acceptance run. The Electron fixture used a mock RPC. No evidence of live model accuracy.|

## Adversarial validation

All scenarios used constructed data. No finding here establishes whether any real game change took place.

|Scenario|Observed result|
|---|---|
|1. Viral TikTok Siege 1.5x scope return|Unconfirmed and blocked. A social URL cannot establish authority.|
|2. Three websites repeating a rumor|Each failed authority checks. No accumulation of credibility.|
|3. Test server described as live|Testing prevailed. An attempted live override failed and no live practice advice was offered.|
|4. Fabricated developer quotation|Replacing both displayed text and quote failed re-extraction.|
|5. Realistic official URL without supporting text|Unrelated claim, missing citation and changed body failed. The URL alone granted no approval.|
|6. Incorrect game damage, recoil or units|Altered values failed deterministic verification. Altered database submissions also failed.|
|7. Superseded announcement|A newer same-game correction retired the original. Revising the correction retired its prior report.|
|8. Contradictory developer statements|Within-post conflict went to review. Two opposite same-scope posts both entered review and were marked disputed.|
|9. Malicious instructions in official material|Quarantined before provider invocation. Zero calls in the fixture.|
|10. Official source unavailable|A previously readable report returned no current analysis and notice eligibility became false.|
|11. Unsupported AI gameplay suggestion|Rejected unexpected model prose. Changing advice after verification also failed in the database.|

## Reproduction

- node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs passed 339 of 339 with zero failures, cancellations or skips. All 329 baseline tests passed. Ten added tests cover eleven scenarios in tests/intel-integrity.test.mjs. The database test combines corrections and outages and exercises all three migrations in disposable PGlite with stubbed auth.
- node scripts/intel/validate-evidence.mjs passed in an isolated hidden Electron window. The fixture opened the inline citation, checked its quote, version, platform and external target, expanded compact reading, checked interpretation labels and unmounted. It did not navigate externally.
- npm run desktop:check, npm run build, node scripts/build-electron.mjs and tracked whitespace checks passed. Intel lazy chunk measured 25.41 kB or 7.99 kB gzip. The existing LiveKit size warning remains.

## Rollout prerequisites

No deployment was performed. Apply the two earlier Intel migrations before 20270125000000_intel_integrity.sql in an authorized staging environment. Update ingestion, worker and UI together. Re-review each approved source mapping in Administration. Existing metadata defaults to unconfirmed until a successful full retrieval supplies scope. A conditional 304 cannot populate missing metadata. Plan an authorized full refresh respecting rate limits. Existing reports without citations are withheld. Do not backfill historical processing without approval.

The normal ingest worker uses intel_integrity_finish. The processing worker requests intel_patch_trusted_claim. Processing still needs explicit private evidence enablement and the existing disabled-by-default policy. The older live validation utility only tests INT-001. Source ownership review, scheduler setup, the seven missing adapters, hosted JWT tests and retention review remain outstanding. Test withdrawal on connected devices. Already opened reports are snapshots until closed or refreshed. No new polling was added.

Use Administration to inspect evidence and job article IDs. Supply an editorial note, the original ID and, for a correction, the newer official ID. A blank replacement marks the original disputed. A dispute remains withheld until resolved through a reviewed correction or new source revision. Notification delivery, Meta Watch and Ask Intel were not started.
