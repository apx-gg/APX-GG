# APX-INT-003 · Personalized Intelligence Engine

15 December 2026 · Revised assignment · Local development

## Audit and implementation

The recovered checkout at d3aa6ed already had 348 tests, including the 339 requested baseline. It included per-game interests, onboarding integration, deterministic ranking, owner-only preferences, private feedback, revision-aware notices and a cited reader. The existing [personalization report](apx-intel-personalization.md) documents those foundations. This pass extends that implementation. No new provider, ingestion pipeline, game launcher or homepage route was added.

|Area|Status|Behavior and limits|
|---|---|---|
|Experience presets|Implemented locally|Competitive, Casual, Hybrid and Customize map onto existing style arrays. Creating content is a separate interest. Existing account interests, game follows, platforms and any recognized onboarding experience seed defaults. The checkout has no separate global four-preset selector. The picker lives in Intel settings. Presets affect relevance only.|
|Per-game identity|Implemented locally|Global choices and individual overrides coexist. Primary and secondary games, roles, names, equipment, topics, platforms and depth remain editable. Disabling onboarding inheritance keeps explicit overrides. Local game detection never adds follows.|
|Ranking and feedback|Implemented locally|Competitive favors direct competitive and balance matches, then equipment, character, mechanics, performance and known issues. Casual covers content, seasons, community, cosmetic and interface changes. Hybrid gives either family the same preset bonus once. Customize skips preset weights. Creator interests remain additive. Existing explicit votes, topic controls, recency, deterministic ties and game-specific reasons remain. No dwell-time scoring.|
|Personalized article|Implemented locally|What this means for you selects cited objects and approved APX perspectives. Practice suggestions require a relevant claim. Quick, Standard and Detailed retain identical evidence. Detailed loads up to 30 revision timestamps and correction counts for a currently published report. Withdrawn content is never replayed.|
|Briefing and availability|Implemented locally|Daily, weekly, major updates only, manual and off. Local calendar, acknowledged revisions and the existing reviewed article gates apply. Major-only uses the existing major/high relevance flag. A healthy empty window shows “You're all caught up.” Missing, failed, stale, future or unverified coverage shows a warning. Briefings are bounded by the existing candidate window, not a complete historical archive.|
|Editorial workspace|Implemented locally|Responsive charcoal panels, crimson accents, primary game artwork from bundled APX assets where available, first-load skeletons and a short entry transition. Reduced motion, low-resource operation, gaming, voice and recording activity suppress decoration. The homepage is unchanged.|
|Widgets and library|Implemented interfaces|src/intel/IntelWidget.tsx renders six widget types in compact, standard and expanded sizes. src/intel/experience.ts provides shared snapshot selectors. The caller supplies ranked rows, briefing, main game, preferences, availability and click handler. GameIntelligence selects patches, important gameplay, known issues, performance or competitive updates by canonical game ID. No component performs a separate fetch. Integration into future homepage and library surfaces remains pending.|
|Notifications|Partial|Existing foreground notices support eligibility modes and DND. Queueing leaves eligible revisions unacknowledged until Intel resumes and checks them against authority, preferences and the existing atomic deduplication RPC. Opting out records a per-account local cutoff while the mounted workspace observes gameplay. Full deletion clears it. The queue is bounded by the current candidate pool. There is no always-on device agent, push delivery, or tracking of game sessions while the app is closed.|
|Security and integrity|Implemented with known limits|Existing RLS and authority gates precede scoring. New reader history is restricted to authenticated readers of the current cited report. Stale games are removed from personalized rows. Unresolved claims stay outside confirmed recommendations. External text stays inert. Lexical status detection and instruction screening cannot catch every paraphrase or injection. No private context or user-specific summaries are sent to AI.|
|Caching and resources|Implemented locally|The existing active snapshot, subscription invalidation, 120 recent articles plus 20 saves and 20 reading entries, bounded pagination and cleanup are reused. No extra polling worker. Platform qualification, freshness and local time are evaluated on snapshot load or refresh. Physical gameplay overhead has not been measured.|

## Validation record

- Full suite passed 356/356 with no failures, skips or cancellations. Eight additional cases in tests/intel-experience.test.mjs preserve all 348 earlier tests. One initial combined-interest ranking regression was corrected before the final run.
- Disposable PostgreSQL through PGlite with simulated auth exercised five Intel migrations, two-account isolation, reset and deletion, deduplication and authorized history access. When the source failed the history RPC returned no revision.
- Desktop type-check, frontend production build, Electron bundle and tracked whitespace checks passed. Intel JavaScript was 55.40 kB, 16.79 kB gzip. Intel CSS was 1.96 kB, 0.87 kB gzip. The existing 583.51 kB LiveKit chunk warning remains.
- An isolated Electron renderer with mocked account and data services passed navigation through evidence disclosures, depth and history, the landing page, healthy and unavailable coverage, 18 widget layouts, canonical game selection, all four presets, per-game overrides and unmount. The independent My Rig navigation audit also passed Simple and Advanced navigation, receipt export/deletion, restart and telemetry cleanup.
- Physically validated scope is limited to local build and isolated app execution on Windows. No live account acceptance, real AI review, gameplay, notification delivery during a real game or protected workload measurements were performed. No paid model invocation occurred.

## Reproduction

```powershell
node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs
npm run desktop:check
npm run build
node scripts/build-electron.mjs
node scripts/intel/validate-evidence.mjs
$env:APX_RIG_AUDIT='1'
node scripts/rig-lab-navigation.mjs
```

## Deployment requirements

After separate authorization apply the four existing Intel migrations in order followed by 20270127000000_intel_history.sql. Test authenticated PostgREST history, account switching, RLS denials, Realtime publication, scheduler freshness, cross-device preference changes, local calendar rollover, notification deduplication, DND and opt-out behavior in staging. Review the remaining seven unsupported ingestion adapters and the verified Steam mappings. Measure gameplay CPU, memory, IPC and protected workload continuity before making efficiency claims. Validate layout and keyboard access on target displays. No hosted deployment, publication, release, Meta Watch or Ask Intel work was performed.
