# APX Game Library implementation tracker

## APX-LIB-006 · Production readiness blocked

[Readiness report](apx-game-library-production-readiness.md). Independent onboarding, safer private history and folder reveal, long-session observation and accessibility checks. 472/472 regressions, 12/12 database subset, type-checks, builds and Electron fixtures passed. Earlier Aimlabs observation failed after four hours. Gates 3–12 await supervised validation. No release.

## APX-LIB-005 · Unified gaming sessions

[Implementation, evidence and supervised procedure](apx-game-library-session-intelligence.md). Local opt-in tracking reuses confirmed Library process observations. Library and Game Hub Sessions provide private recaps, history, comparisons, widgets and evidence controls. Automated Windows checks passed 468/468, both type-checks, both builds and the Electron fixture. Journal cost is synthetic. Physical overhead, real capture and protected workload continuity remain unverified. LIB-004B acceptance stays open.


## APX-LIB-UI-001 · Game Library visual redesign

Local implementation on top of ba29483. The Library opens on Installed. Select a card to feature it temporarily, or use its menu to pin it. Play uses the existing preferred installation and authorization service. Game Hub settings retain launch profile editing. Right-click, Shift+F10 or the options button opens secondary actions. Manage installations contains paths, defaults, previews, activity, tags and Studio links. Folder reveal accepts a saved profile ID and validates the registered game file in the main process. Discovery and manual registration remain under Manage.

View options include presets, density, sizes, list layout, artwork, banner and section order and visibility. Existing local custom artwork and packaged images are reused. Missing covers use generated initials. The mismatched FragPunk cover is suppressed in the Library. No external artwork source or polling service was added.

Windows validation used isolated Electron fixtures with production CSS and simulated installation data. At 1280×720, 1920×1080 and 2560×1440 the standard grid showed 5, 7 and 8 columns with 220, 278 and 278 px banners respectively. First-row cards were visible at every size. These are Library viewport results. The desktop shell and scaling may change available width. Reproduce after the production build with node scripts/library-ui.mjs --screenshots. Twelve captures are local under build/rig-validation/library-ui-001.

Regression 460/460 with no skips, failures or cancellations. Desktop and frontend type-checks, frontend production build, Electron bundle and interactive Library fixture passed. The existing bundle size warning remains. No physical gameplay, native folder reveal or restoration acceptance is inferred. LIB-004B remains pending.


## APX-LIB-DISC-003 · Automatic discovery UX amendment

The desktop tour offers local discovery permission. Allow starts a background check of enabled providers. Users may continue through the tour, decline without repeated prompts, or change the preference in Game Library → Manage or My Rig. The main Library includes installed and favorite filters, recent activity, featured games and Game Hubs. Manual registration and troubleshooting remain in Manage.

Verified launcher metadata can populate the Library and My Rig even without launch support. Steam and Epic send progressive batches, with review items separated from accepted listings. Supported unique executable matches create device profiles with no launch or optimization grants. A missing, untouched automatic profile can be rebound to a new location under a fresh profile identity. Ambiguous or customized profiles require review. Discovery checks enabled launcher locations on consent, startup, eligible focus or process hints and at five-minute idle intervals. No new process watcher or automatic deep scan. External process recognition depends on available shared observations and launcher evidence.

The Aimlabs preflight exposed a small Unity player filtered out in favor of a crash helper. Discovery now checks Unity layout and rejects Unity crash helpers. Windows gameplay validation remains paused. No game was launched to validate this amendment.

Automated checks passed on Windows. Regression 459/459 including the 453-test baseline, desktop and frontend type-checks, frontend production build, Electron bundle and isolated Library interaction fixture. The frontend chunk warning remains. The fixture simulates launcher metadata. Live onboarding, relocation and external launches still need supervised confirmation. LIB-004 physical acceptance remains open.


## APX-LIB-004B · Windows reconciliation · 2026-12-19

[Windows acceptance record](apx-game-library-windows-acceptance.md) · Recovered 8822017 → 2b19a33 → 17ec5bc on codex/lib004b-windows. All 453 tests passed including the recovered Rig archive, plus three adaptive reruns, both type-checks, both builds and the Electron fixture. Checklist 1–2 complete. Supervised checks 3–12 deferred by operator. LIB-004 remains open.


## APX-LIB-001 · Unified Game Library and Discovery

Local implementation and automated validation complete. Shared Rig discovery, canonical joins, account-scoped preferences, collections, card layouts, Studio links, profile interests and gated Intel navigation. 408/408 tests passed. Both builds, desktop and handler checks, isolated Electron interactions and read-only physical scan completed.

Steam returned three present folders. Additional physical launcher, protected-workload and authenticated integration checks remain open. [Evidence and limits](apx-game-library-foundation.md).

LIB-002 has not begun. No game launching or deployment.

## APX-LIB-002 · Game launching and execution

Implemented locally with Steam and confirmed standalone Windows adapters, native confirmation, installation choice, bounded Rig lifecycle monitoring and local activity history. 417/417 tests, both type-checks, both builds and isolated UI tests passed. Read-only Windows preflight verified the running Steam client and protocol registration. No real game launched. Physical gameplay, client transitions and protected-workload validation remain outstanding. [Report and supervised procedure](apx-game-library-launching.md). LIB-003 has not started.

## APX-LIB-003 · Individual Game Hubs

Local implementation on 2026-12-18. Eight destinations, shared game-specific reads, contextual return links, reusable cards and four presentation presets. Final 423/423 tests passed after an intermittent existing Rig fixture failure. Desktop and server checks, both builds and isolated interaction tests passed. [Report and physical checklist](apx-game-library-hubs.md). No real games launched. Supervised gameplay, authenticated integrations and protected-workload continuity remain pending.

## APX-LIB-004 · Personalized launch profiles and session orchestration

Original LIB-004 snapshot based on 8822017. Named profiles, preview, one-time native authorization, process-confirmed telemetry, overlay and resource leases, supervised Studio capture and recovery indicators. [Scope, evidence and Windows procedure](apx-game-library-launch-profiles.md). Linux regression passed 439/440 with no skips, including all 17 additions. The original Rig archive is missing. The adaptive clock fixture passed 12 repeated runs. Desktop and handler checks, both builds and simulated Electron interactions passed. See LIB-004A for current status.

## APX-LIB-004A · Workspace reconciliation and recovery

Local WIP on codex/lib004. Verified all 28 files against 8822017 and preserved the original work at 2b19a33. Added native scoped approvals, revocation, emergency disable, overlay deferral and summaries, and Rig session and restoration visibility. Linux passed 452/453 with zero skips. The missing physical archive accounts for the single failed baseline case. All 30 additions passed. The isolated adaptive test file passed 20 repeated runs plus the delayed check. Both type-checks, builds, database fixtures and updated headless UI passed. [Recovery, evidence and Windows handoff](apx-game-library-launch-profiles-recovery.md). Pending SSD reconciliation, authentic measurement evidence, clean regression and 12 supervised Windows cases. No release or LIB-005 work.
