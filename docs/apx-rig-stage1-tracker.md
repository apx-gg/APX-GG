# APX Rig Stage 1 implementation tracker

This tracker separates code-path coverage from physical machine validation. Automated tests do not count as physical validation.

| Ticket | Status | Evidence / remaining work |
|---|---|---|
| RIG-ST1-001 Architecture audit | Complete | Read-only audit recorded the existing architecture, data flow, capability gaps and baseline test results. |
| RIG-ST1-002 Advanced hardware detection | Partial | CPU/cache, GPU identifiers, memory, modules, firmware, OS build, chassis and optional physical drives are detected. NVIDIA adapters can now be identified by UUID/PCI ID using the installed driver tool. Adapter LUID-to-device mapping, integrated/dedicated classification beyond explicit names, supported GPU APIs/codecs and full topology remain incomplete. |
| RIG-ST1-003 Real-time resource monitoring | Partial | Shared bounded history now includes aggregate/per-core CPU and memory, Windows GPU engine and adapter memory counters, NVIDIA utilization/VRAM/encode/decode/temperature/clock/power where available, physical-disk read/write/active time, and network adapter throughput. Missing readings remain null. Long-run stability, vendor coverage and mode-by-mode overhead remain unvalidated. |
| RIG-ST1-004 Process intelligence | Partial | Added read-only Windows process sampling while Processes is visible, conservative categories, CPU deltas, working/private memory, inaccessible states and PID-reuse protection. Per-process GPU/disk/network, publisher, parent/foreground detection and physical overhead validation remain unavailable. |
| RIG-ST1-005 Thermal monitoring | Partial; CPU sensors blocked | NVIDIA driver telemetry supplies GPU core temperature, driver-reported thermal/power throttle flags and a reported temperature limit where supported. CPU package/core, GPU hotspot/memory, SSD, motherboard and fan sensors remain unavailable. Thermal observations are not treated as diagnoses. |
| RIG-ST1-006 Display intelligence | Partial | Active displays, resolution, refresh rate, scale and primary status are read through Electron's Windows display provider on each Rig refresh. Supported modes, native-mode confirmation, HDR/VRR, adapter mapping and physical hotplug validation remain. |
| RIG-ST1-007 Storage intelligence | Partial | Logical volumes, optional physical-drive details, capacity, explicit cancellable read/write benchmark and live Windows per-disk read/write/active-time counters are available. Response time, reliable volume-to-device mapping, health telemetry and physical drive-type validation remain. |
| RIG-ST1-008 Unified diagnostics | Partial | Overview, Hardware, Performance, Processes, Thermals, Displays, Storage and Diagnostics are present. Sanitized report preview/export and evidence-based CPU/memory/storage findings remain; new GPU and storage/network telemetry is surfaced without treating absent data as zero. Physical validation and measured overhead prevent acceptance. |

## Implementation evidence

- `src/rig/hardwareInventory.ts`: typed inventory parsing with explicit missing values and no serial-number fields.
- `electron/studio/StudioHardware.ts`: cached Windows inventory queries and bounded CPU/memory telemetry.
- `electron/studio/RigWindowsTelemetry.ts`: one persistent PowerShell Windows Performance Counter sampler plus an optional persistent `nvidia-smi` stream, started only while Rig is visible or background monitoring is enabled; children stop on navigation, opt-out, or app quit. Actual provider interval is measured and shown in Rig. Counter names are currently English-localized, so other Windows display languages need a localized/native PDH implementation.
- `src/rig/windowsTelemetry.ts`: validates and aggregates per-adapter GPU engine/memory, per-disk, per-network and NVIDIA readings without adding unrelated engine percentages.
- `src/rig/telemetry.ts`, `processes.ts`, `diagnostics.ts`, `storageBenchmark.ts`: measurements, conservative process classification, report construction and benchmark validation.
- `electron/studio/RigProcessMonitor.ts`, `RigStorageBenchmark.ts`: scoped process sampler and cancellable temporary-file benchmark.
- `src/pages/RigPage.tsx`: Rig dashboard and unsupported/stale states.
- `tests/rig-*.test.ts`: parsers, bounded telemetry, process handling, diagnostics and storage benchmark behavior.
- Provider references: [Microsoft Get-Counter](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.diagnostics/get-counter/) and [NVIDIA System Management Interface](https://docs.nvidia.com/deploy/nvidia-smi/).

## Validation

- Fresh full discovered Node test suite after Stage 2 audit model coverage: **139 passed, 0 failed, 0 skipped**.
- `npm run desktop:check`: passed.
- `npm run build`: passed; Vite retains the existing large-chunk warning.
- Windows provider runtime smoke check: passed on the development PC. Windows counters returned two adapter LUID groups, disk groups and network adapters; `nvidia-smi` identified one NVIDIA GeForce RTX 5060. Idle readings were approximately 1–2% GPU, 0.74 GiB / 8.15 GiB dedicated memory, 0% encoder/decoder, 38.6–38.8 °C, 2520–2535 MHz and 25.4–25.9 W, with no active NVIDIA thermal or power throttle flags. After restricting Windows wildcard GPU counters to relevant graphics/compute/encode/decode engine types, a 6.5-second run measured Windows counters every 1.056 s, NVIDIA every 1.012 s, and the PowerShell sampler at 0.277% of system CPU. An initial all-engine query measured 1.847 s / 2.953%, so the measured change reduced collector CPU cost by about 91% on this machine. This was an idle smoke check, not gameplay or recording validation.
- A separate direct `Get-Counter` sample returned GPU engine/memory, physical disk and network counters. No readings from an APX gameplay or recording session have been claimed.
- Studio output verification: **passed** when run alone; decoded a 1280×720 WebM with source ordering, opacity, rotation, crop/mirror, placement and text checks passing. The concurrent run measured 28.5 FPS and failed its measured-telemetry threshold while builds/tests were running; the isolated run measured 30.1 capture FPS, 28.7 composition FPS, 0 drops and passed.
- `npm run build`: passed; Vite reports the existing large-chunk warning.
- `npm run desktop:check`: passed.
- `npm run lint`: exit 0 with existing repository warnings.
- Physical gameplay GPU/VRAM accuracy, hardware encoder activity during APX recording, reference-utility comparison, CPU thermal monitoring, monitor hotplug, multiple physical GPU mapping, sustained telemetry stability, low-storage behavior and long-duration recording still need validation.
- Rig overhead has **not** been measured in the requested scenario matrix. Electron reports combined APX CPU and working-set memory; the Windows sampler now reports its own process CPU and actual sample interval. The tested one-PC idle collector cost was 0.277% system CPU; scenario-specific APX CPU/GPU/memory, renderer frequency, NVIDIA helper cost and native recording worker attribution remain unmeasured.
- Windows GPU Performance Counters and NVIDIA's installed `nvidia-smi` interface require no added package, driver, service or elevation. NVIDIA-only temperature/encoder/power metrics are explicitly unavailable on unsupported adapters. Windows GPU LUIDs are retained separately where they cannot be safely mapped to a named physical adapter.

### Physical validation for Alex's Windows PC

1. Open **My Rig → Advanced → Live graphs**. In **Settings**, enable GPU, VRAM, encoder, temperature, disk and network graphs. Keep the Performance page visible for the capture period.
2. At idle, compare the GPU name, GPU utilization, VRAM, temperature, clock, power and throttle status against NVIDIA App or Task Manager. Record the comparison and timestamp; expected values can vary by a few seconds between providers.
3. Launch a game and play a repeatable scene for at least 10 minutes. Confirm utilization and VRAM rise and fall with workload, and verify disk/network counters reflect real traffic without dropping to fabricated zero when unavailable.
4. Start an APX recording using the Native hardware encoder if enabled on this dev build. Record for 2 minutes, stop, and verify the NVIDIA encoder graph changes during capture. Repeat with Compatibility to compare the actual encoder path.
5. If a second monitor is connected, disconnect and reconnect it through Windows display settings or a safe cable reconnect. Check the Displays list for the correct count, active resolution and refresh after each change. Do not change display settings from Rig.
6. Reorder dashboard cards, change graph colors/visibility and temperature units, close APX fully, reopen it, and verify settings/layout restore.
7. Keep Rig visible during a 30-minute game and recording session, then a separate two-hour telemetry run if practical. Check for stale samples, missed reconnects, rising memory use or abnormal collector CPU.
8. For the overhead matrix, capture at least 3 minutes each for idle, Simple, Advanced Dashboard, Live graphs, Hybrid, minimized, Studio recording, and recording plus gameplay. Record APX process CPU/memory, collector CPU shown in Rig, GPU process/system load from Task Manager, renderer cadence, and any Native worker process. Avoid concurrent exports or other changing workloads.

These physical checks have not been performed by automation and are required before Stage 1 can be accepted. Current Stage 1 statuses remain partial; CPU sensor availability, display capability coverage and matched scenario overhead are unresolved.

## Follow-on work and physical validation status

Per the revised development policy, implementation can proceed independently of physical acceptance. Stage 2 implementation and parts of Stages 3–4 are in progress; see the [master implementation tracker](apx-master-implementation-tracker.md) for current implementation, automated-test and physical-validation statuses. Stage 1 remains partial because of CPU sensor coverage and the physical validation listed above. Stage 1 physical gaps block verification of affected hardware claims, not independent Rig software development.

### Game Boost implementation — 2026-12-12

| Capability | Implementation status | Automated status | Physical status |
|---|---|---|---|
| Explicit game matching and session lifecycle | Partial: Steam metadata scan, explicit executable association, unique-owner process matching, multiple profile sessions and monitoring state are implemented. Other launcher catalogs and foreground/game identity verification remain. | Covered by the fresh **189 passed, 0 failed, 0 skipped** run. | Game launch/exit and ambiguous-process cases require Windows validation. |
| Game Boost execution | Software connected for one supported action, temporary Windows plan selection. See execution validation below. | Transaction and session tests passed. | Live Windows game and recovery validation pending. |
| Restoration and recovery | Partial: game exit, manual stop and normal shutdown attempt restore; startup recovery retries interrupted owned actions. External changes are preserved and marked recovery-required. | Mocked stop/recovery/conflict tests pass. | Verify restore on game exit, APX restart/crash and external plan changes on Windows. |
| Hardware-aware selection | Fresh per-game evidence and power-source checks gate the plan proposal. | Pressure and staleness tests passed. | Verify vendor telemetry and power-source detection. |
| FPS and frame-time collection | Optional external PresentMon 2.3.1, Intel signature checked, PID/swapchain-scoped application-present intervals, rolling lows, percentiles, stutters and history. No binary is bundled. | Parser, header, PID and matched CSV tests pass in the 189-test suite. | Validate real game coverage and anti-cheat compatibility. |

### First hardware measurements — 2026-12-12

**Partial. Net gameplay benefit remains unknown.** [Results and raw measurements](rig-validation-2026-12-12/report.md) · [Five-mode protocol](rig-validation-2026-12-12/protocol.md)

- Fixed the real PresentMon 2.3.1 v1 header mismatch and drained late rows at shutdown. A hidden D3D11 timing control captured 1,349 of 1,349 independently timed intervals. The shutdown run recovered 17 late intervals. Game menus, loads, focus changes and anti-cheat compatibility still need game-specific checks.
- Six control runs in reverse-order blocks sampled closed, hidden inactive Electron and background monitoring. Monitoring averaged 0.480% system CPU and 580.74 MiB summed working set, versus 0.007% and 331.80 MiB inactive. Include native workers in overhead reporting. No gameplay inference from this timing control.
- Atlas remained active. No live plan switch, physical restore or enabled/minimized Boost runs. A selected game, repeatable scene and manual approval are outstanding. Interrupted restoration and external conflicts passed with isolated simulated adapters.
- **189 passed, 0 failed, 0 skipped** including archived capture checks. Desktop type-check, frontend production and Electron builds passed. Existing Vite chunk-size warning remains. No release.

### Game Boost execution validation — 2026-12-12

Reconciliation fresh run: **189 passed, 0 failed, 0 skipped** via `node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs`; `npm run desktop:check` and `npm run build` passed. The earlier **187** report is retained as the prior run; no release or publication occurred.

- Execution and recovery use the existing allowlist and verified Windows plan transaction. Native consent can authorize a specific plan transition and game configuration for later eligible sessions. Auto-start alone grants monitoring only. No clock, voltage, startup or driver adjustments. Tests include consent, revalidation, serial sessions, overlap, exit during verification and simulated restart with the transaction service and a mock Windows adapter.
- Selection requires AC for CPU-driven performance changes or battery for the efficiency goal. Sustained CPU, GPU, VRAM, memory, disk and temperature pressure are suspected limitations. Driver-reported throttle states are confirmed observations. Missing or competing evidence can skip execution.
- Simple Games shows activation, goals, detection, results and restoration state. Advanced adds plan control, CPU/GPU and frame graphs, observations, overhead and restoration history. Frame capture is opt-in. Intel-signed PresentMon 2.3.1 started against a non-rendering process and stopped without a remaining APX ETW session. Live game frame capture remains unverified.
- Minimal Footprint Mode uses background identity polling and shared telemetry. The isolated Windows worker returned 28 samples in 30.4804924 seconds on 16 logical CPUs, consuming 0.265625 CPU-seconds with 85.58984375 MiB final working set. Node harness CPU time was 0.063 seconds. These measurements exclude the rest of APX.
- [Physical validation and benchmark procedure](rig-game-boost-validation.md) includes matched APX-closed runs and a tested CSV comparison tool. Real game detection, plan changes and restoration, crash recovery, anti-cheat compatibility, workload continuity, dashboard interaction and full-app overhead remain pending. No system settings were changed and no performance improvement is claimed.

Recovery note: continue only in the verified C: recovery worktree recorded in the master tracker. The X: checkout experienced fatal I/O and contains an unreadable Git object; do not build or repair the failing volume as part of Rig work.

### Stage 2 — Optimization Engine

1. RIG-ST2-001 System Configuration Audit
2. RIG-ST2-002 Intelligent Recommendation Engine
3. RIG-ST2-003 Safe Optimization Execution
4. RIG-ST2-004 Optimization History and Recovery
5. RIG-ST2-005 Startup Application Manager
6. RIG-ST2-006 Intelligent Power Management
7. RIG-ST2-007 Dedicated Rig Settings

### Stage 3 — Gaming Intelligence

1. RIG-ST3-001 Automatic Game Detection
2. RIG-ST3-002 Per-Game Optimization Profiles
3. RIG-ST3-003 APX Game Boost
4. RIG-ST3-004 FPS Monitoring
5. RIG-ST3-005 Frame-Time Intelligence
6. RIG-ST3-006 Before-and-After Benchmarking
7. RIG-ST3-007 Automatic Session Restoration

**Readiness note:** software foundations may proceed while physical validation is pending; game detection accuracy, Game Boost effects and performance claims remain unverified until Windows hardware testing.

### Stage 4 — Ecosystem Integration

1. RIG-ST4-001 Studio Adaptive Engine Integration
2. RIG-ST4-002 Intelligent Resource Allocation
3. RIG-ST4-003 Background Workload Management
4. RIG-ST4-004 Hardware Bottleneck Intelligence
5. RIG-ST4-005 Personalized Game Recommendations
6. RIG-ST4-006 Performance Session History
7. RIG-ST4-007 Automatic Optimization Recommendations
8. RIG-ST4-008 APX Home Integration Contract
9. RIG-ST4-009 Unified Session Preparation

**Gate:** Prerequisite stages must be completed and validated before Stage 4 integration begins.

### RIG-ADV-001 — Optimization Lab

- Implementation — Dedicated Games-adjacent workspace, repeatable manual baseline and individual plan trials, warm-up and timed PresentMon windows, local snapshots, review, cancellation and journal recovery.
- Automated validation — Capture windows, mismatches and validation passed, along with desktop check and build.
- Physical validation — Pending game, cancellation and Windows restoration checks.

### RIG-ADV-002 — Performance Target

- Global target — Implemented and persisted in the existing local settings store; legacy profiles preserve explicit overrides and profiles without a target inherit the global default.
- Objectives — Implemented: FPS presets/custom, selected-display refresh, uncapped, consistency, efficiency and balanced performance/visual-quality. Consistency evaluates rolling 1% low, frame-time variability, P99 and stutter rate. Efficiency requires measured GPU watts plus a comparable baseline. Balanced uses the chosen performance goal, unchanged recorded graphics conditions and baseline FPS/P99; visual quality is not inferred from FPS.
- Measurement — Implemented: 30-second rolling target scoring, 5-second status hysteresis, valid and expected duration, coverage, invalid samples, capture interruptions, sample sufficiency, measurement quality and explicit not-assessed statistical confidence. Lab saves the objective, criteria and display snapshot, and mismatched objectives/displays are not comparable.
- Display choice — Implemented manual per-game/global/Lab selection and single-monitor fallback. Automatic gaming-window monitor association is unavailable, so multi-monitor refresh matching requires user selection.
- Automated validation — 215 passed, 0 failed, 0 skipped in the fresh full regression suite. Desktop type-check, frontend production build and Electron bundle build pass.
- Physical validation — Pending Windows gameplay checks for monitor selection, refresh matching, PresentMon coverage and interruption behavior, sensor power readings, and live status transitions. No frame cap or game/driver graphics configuration is changed.

### RIG-ADV-003 — Optimization Memory

- Implementation — Versioned local evidence store is separate from Lab evidence and authorization. Opt-in ingestion requires accepted comparison, applied action and verified restoration. My Rig provides filters, evidence details, record deletion, confirmed clearing, sanitized export and source-run links. Hardware/display changes mark old evidence for revalidation. Regressions warn only for exact matching fingerprints within 30 days.
- Automated validation — Classification, objective-specific evaluation, missing power data, coverage/restoration gates, malformed records, duplicate handling, invalidation, interrupted-write backup recovery and sanitized export tests pass (8 memory tests).
- Physical validation — Pending repeated comparable Windows Lab trials and verification of invalidation after real driver/game/display changes; no hardware-specific performance gain claimed.

### RIG-DISC-002 — Game Discovery Completion · 2026-12-12

- Implementation — Manual registration supports executable, install folder, Windows shortcut, drag/drop, custom name/artwork, primary and associated executable paths, editing and path repair. Paths are checked without executing binaries. Deep Scan now supports configured/multiple volumes and folders, bounded depth/count, exclusions, progress, pause/resume/cancel, candidate review and workload-aware suspension. Live discovery consumes the existing process-monitor snapshots and explicit game identities; offers support add, dismiss and ignore. Game Library includes grid/list layouts, search/sort/launcher filters and profile actions. Discovery preferences are local and persistent. Existing Optimization Memory evidence is retained and relevant detected changes mark it for revalidation from refresh events.
- Launcher status — Steam and Epic supported. Ubisoft partial (documented default location only, user review required). Riot partial (known vendor-published default executable locations only, custom location requires manual registration or Deep Scan). Battle.net, EA, Xbox/Game Pass, Rockstar, GOG Galaxy and Minecraft remain unavailable; no unverified/private manifest formats are claimed.
- Automated validation — **234 passed, 0 failed, 0 skipped** across `tests/*.test.ts` and `tests/*.test.mjs`; desktop type-check passed; TypeScript + Vite production build passed with the existing DirectVoiceControl chunk-size warning; Electron bundle build passed.
- Physical validation — Windows shortcut and drag/drop workflow, multi-drive library behavior, launcher paths, disconnected-drive recovery, workload pause/resume, live-process identity precision, and real-world evidence invalidation still require owner testing.

### RIG-ADV-004 — Frame Guard

- Implementation — Actual presents feed a 5–15 bucket rolling reference, configurable spike and sustained drop checks, and last 40 correlated observations persisted with the session. Passive only.
- Automated validation — Threshold validation, sustained degradation, recovery, missing telemetry and bounded event history passed.
- Physical validation — Validate live game capture timestamps and driver metrics. Correlations cannot prove causation.

### RIG-ADV-005 — Performance Receipt

- Implementation — Matched Lab receipts show baseline, verified action, restoration, paired changes, frame metrics, hardware and Electron overhead with explicit confidence limits.
- Automated validation — Comparable averages, missing telemetry and empty evidence tests passed.
- Physical validation — Require reviewed in-game pairs. No causal attribution or measured gain.

### RIG-ADV-006 — Adaptive Performance Engine

- Implementation — Ranked verified reversible plan candidates by repeated matched FPS and low-percentile evidence, goal, current safety gates and unmet objectives. No eligible benefit defaults to maintaining settings. Automatic use additionally requires exact authorization. Historical comparison retained in receipts.
- Automated validation — Eligibility, met targets, stale drivers, no samples and no evidence checks passed.
- Physical validation — Validate evidence invalidation after driver and game changes and consent lifecycle on Windows.

### RIG-ADV-007 — Optimization capabilities

- Implementation — Read-only processor policy and plan fingerprints supplement existing verified switching. See apx-rig-hardware-integration-research.md for Windows, display, scheduling and vendor decisions. Other hardware writes unavailable.
- Automated validation — AC, DC, corrupt readings and plan eligibility checks passed.
- Physical validation — Queried five installed Windows plans on AC. Writes and recovery still require isolated physical approval.

### RIG-DISC-001 — Universal Game Discovery

- Implementation — Steam and Epic Quick Scan adapters are wired through secure main-process IPC. Deep Scan uses a native folder picker, bounded directory/depth limits, symlink/protected-folder skips, corroborating game markers, progress and cancellation. Both flows validate install directories, maintain installation identity and require review. Unsupported launchers are explicitly labeled.
- Automated validation — 4 parser/identity tests, 4 service tests, plus complete suite: 228 passed, 0 failed, 0 skipped. Desktop type-check, frontend production build and Electron bundle build pass.
- Historical status — This was the DISC-001 baseline; the subsequent RIG-DISC-002 entry above supersedes this implementation status. Physical validation remains pending.
- Physical validation — Verify actual Steam and Epic paths and multiple libraries on Alex's Windows PC; no launcher other than Steam/Epic has been tested or advertised as supported.

### RIG-ADV-008 — Resource efficiency

- Implementation — Lazy routes including Rig, Settings and secondary pages. Settings loads Rig on demand. Targeted small profile lists use a filtered identity worker. Voice and recording lifecycles remain unchanged.
- Automated validation — Process-tree sampling and missing-data regression passed. App JS measured 992.47 kB before splitting and 429.75 kB in the trial build.
- Physical validation — Four hidden Direct3D control runs (51–54, ABBA) averaged 0.4745% to 0.4593% machine CPU and 577.54 to 572.97 MiB working set including ten APX processes. See rig-validation-2026-12-12/resources-adv008.json. No gameplay inference.

### Advanced validation closeout · 2026-12-12

See [advanced workflow, evidence rules, results and physical gates](rig-advanced-validation.md). This supersedes earlier reconciliation statuses. Fresh full suite **202 passed, 0 failed, 0 skipped, 0 cancelled**. Desktop type-check, Vite production and Electron builds passed. DirectVoiceControl remains above 500 kB. Two isolated 30-second Lab baselines reached review and were excluded from evidence. No actual game benefit, live power transition or protected workload continuity has been verified. Atlas remained active.

### RIG-ADV-001 · Optimization Lab workflow verification

- Implementation — Desktop My Rig → Optimization Lab in Simple and Tools → Optimization Lab in Advanced. Registered/detected profiles, 30/60/120-second and custom windows, measured frame coverage, timed baseline and approved single-plan runs, cancellation, recovery, reviewed local history and saved comparisons. Five outcomes use matched pairs, paired variability and explicit compatibility checks. Missing values remain unavailable.
- Automated validation — Fresh full regression suite **207 passed, 0 failed, 0 skipped, 0 cancelled**. Desktop type-check, frontend production build, Electron build, diff checks and isolated Simple/Advanced navigation passed. Vite warned about DirectVoiceControl (578.23 kB). Mocked transactions covered verified restoration, cancellation, interrupted recovery, conflicts and persisted comparisons.
- Physical validation — [Control results and outstanding live checks](rig-adv-001-physical-validation.md). Direct3D control produced 1,920 measured intervals in 29.9819 seconds and 30 telemetry samples. Excluded from game evidence. Real gameplay, native approvals and physical plan restoration remain open. No performance gain claimed. No publication or release.

### RIG-ADV-004 · Frame Guard and Performance Target integration · 2026-12-13

- Implemented shared per-PID PresentMon subscriptions, bounded adaptive detection, timestamped hardware correlation, session checkpoints, Advanced Frame Guard charts and event inspection, Simple summaries, opt-in alerts and benchmark links. Controlled evidence and gameplay observations remain separate. Reviewed restoration uses existing verified session ownership. No new automatic changes.
- RIG-ADV-002 integration preserves global and per-game objectives and temporary Lab selection. Corrected measured-time coverage, refresh budget scoring, stale readings and comparison context. Added hardware and reviewed history context, objective history and configurable overlays.
- Fresh regression run passed 241 tests with zero failures, skips or cancellations. Desktop type-check, frontend production build, Electron bundle, isolated Simple/Advanced navigation including Frame Guard and Git diff checks passed. DirectVoiceControl remains 578.23 kB. The isolated overlay reported shortcut registration warnings.
- Final hidden Windows Direct3D control recorded 1,930 intervals in 29.9882 seconds with 30 telemetry samples. Concurrent live history persisted 38 graph blocks and one observation. Excluded from benchmark evidence. No plan transaction, publication or release. [Detection rules, control costs, limitations and separate physical gates](rig-frame-guard-validation.md).

### RIG-ADV-005 · Performance Receipts · 2026-12-13

- My Rig → Performance Receipts in Simple and Advanced. Automatic session and Lab archives, interrupted and recovered states, target and measurement history, original Guard events, linked Memory evidence, verified action audit, process-tree cost, retention, deletion and local JSON, CSV and text sharing. Gameplay observations never confer a Lab verdict.
- Validation passed 247 tests with zero failures, skips or cancellations. Desktop type-check, production frontend, Electron bundle, isolated navigation, actual export downloads, deletion and Git diff checks passed. Vite flagged DirectVoiceControl at 578.23 kB.
- Separate Windows controls verified interrupted and natural-exit receipts. The completed session had 4,199 intervals and 93.06% coverage, correctly labeled partial. The concurrent excluded baseline measured 1,917 intervals at 99.95% coverage. The independent replay hotkey probe returned Windows error 1409, already registered, with another APX instance active. Owner unknown. No shortcut changes, plan writes, publication or release.
- [Report semantics, sanitized measurements, shortcut investigation and physical validation gates](rig-performance-receipts.md). Real-game benefit, physical restoration and protected workload continuity remain unverified.

### RIG-ADV-006 · Local Adaptive Performance Engine · 2026-12-13

- Main-process decisions now use fresh telemetry, the resolved performance objective, verified Lab pairs, matching Optimization Memory and Frame Guard findings. My Rig includes Observe by default, Recommend, Adaptive, a global emergency disable, revocable 30-day scoped approvals, an action registry, decision history and receipt evidence. Only the verified Windows power-plan transaction is registered. No automatic response to a single spike.
- Automated validation passed 253 tests, zero failures, skips or cancellations. Desktop type-check, frontend production build, Electron bundle, isolated Simple and Advanced navigation and Git diff checks passed. The DirectVoiceControl chunk and isolated replay shortcut warnings remain.
- Two isolated Windows Direct3D controls recorded three and four decisions respectively with zero grants and zero actions. Both baselines were excluded from controlled evidence. Verified transaction execution and recovery used simulated adapters. No real game improvement, physical write or workload continuity claim. No publication or release.
- [Decision rules, controls and outstanding physical checks](rig-adaptive-performance.md) · [Measured control records](rig-adaptive-controls.json).

## RIG-ADV-007 · Optimization Center · 2026-12-13

- Added Simple and Advanced hardware diagnostics and recommendations across eight sections. [Capability matrix, measured readings and remaining validation](rig-optimization-center.md).
- Added individually prepared processor minimum, maximum, boost and energy preference trials for AC or battery. Activation uses the existing plan transaction with policy validation, Lab, Memory, Adaptive authorization, Guard and receipts. Desktop refresh preview and reviewed application closure are manual only. Graphics and game settings remain advisory.
- Fresh validation passed 263 tests with zero failures, cancellations or skips, desktop type-check, production frontend, Electron bundle, isolated navigation in both modes, receipt exports and deletion, and Git diff checks. Vite warned about DirectVoiceControl at 578.23 kB.
- Physical checks were read-only. AMD x64, discrete RTX 5060, 344 readable power indices, memory and storage counters. Windows accepted a 120 Hz test while the display remained at 240 Hz and High performance stayed active. Physical writes, recovery, closure and matched gameplay results remain unvalidated. No performance claim, release or ADV-008 work.

## RIG-ADV-008 · Resource Intelligence and Ecosystem Efficiency · 2026-12-13

- Added shared lifecycle policy and protected workload tracking, five operating profiles, independent telemetry owners, Resource Monitor in Settings and My Rig, receipt context, optional refresh and preview limits, restart-only acceleration preference, instance locking and shortcut conflict guidance. Deferred editor and LiveKit loads. Existing recovery and active recording paths retained.
- [Resource efficiency validation, audit, budgets and raw samples](rig-resource-efficiency.md). Fresh/warm window show 1,553/1,201 → 486/376 ms. First Rig import and snapshot 94/42 → 319/278 ms. Hidden synthetic process tree averaged 0.48% CPU both times and 350.07 → 345.60 MiB private memory. Warm visible and settling CPU rose. No general or gameplay performance conclusion.
- 270 tests passed, no failures, skips or cancellations. Desktop type-check, production frontend, Electron bundle, isolated Simple and Advanced navigation, exports, deletion and whitespace checks passed. The same-profile second launch exited with code 0. The 121.23-second ownership control passed 60 cycles, cleanup and preference restart. First versus last five private means rose by 11.30 MiB. Long-run retention is unresolved.
- LiveKit remains 583.51 kB and loads on join. Physical gameplay, voice, recording, replay, media and combined validation remain pending. No publishing, release or hardware tuning.

## RIG-HT-001 · Hardware Tuning Foundation · 2026-12-13

- Added My Rig → Hardware Tuning in Simple and Advanced, versioned processor, graphics and memory capabilities, bounded provider inspection, persistent intent profiles, a separate observation-only transaction journal and emergency disable. No device setter or Adaptive tuning action exists.
- [Vendor compatibility and capability report](rig-hardware-tuning.md) and [real Windows readings](rig-tuning-readings.json). On the Ryzen 7 5800X and RTX 5060 host, 12 of 31 capabilities provided read-only data, 11 were unknown and 8 adjustments unsupported. Corrected NVIDIA thermal margin interpretation and repaired the Windows inventory query. RAM reported two 16 GiB DDR4 modules.
- Fresh verification passed 279 tests with no failures, skips or cancellations, desktop type-check, production frontend, Electron bundle, isolated navigation, receipt checks, Windows read-only control and diff checks. Existing LiveKit warning remains. Recovery and configuration transitions were simulated. Direct vendor write compatibility and physical restoration remain unverified. No hardware writes, Stability Lab, AutoTune, publication or release.

## RIG-SL-001 · 2026-12-13 · Stability Lab foundation

My Rig now includes manual idle and recovery monitoring and gated 1–4 MiB application memory checks, desktop supervision, Windows event correlation, checkpoint recovery, profile references, receipts and sanitized history exports. CPU workers are development-only. GPU and combined execution remain unavailable. Physical validation pending. Hardware tuning remains disabled. No AutoTune or release.

287 tests passed, zero failed or skipped. Desktop type-check, frontend production build, Electron bundle, Simple and Advanced navigation and receipt smoke checks passed. LiveKit chunk warning remains. See [implementation and validation report](rig-stability-lab.md).

## RIG-UI-001 · My Rig visual polish · 2026-12-13

Grouped workspace navigation, hardware header, sticky mode switch, status footer, responsive dashboard panels and bounded motion use the existing snapshots and resource policy. No provider, safety or hardware control changes. Simple and Advanced dashboard previews inspected in the isolated Electron test. Run scripts/rig-lab-navigation.mjs with APX_RIG_PREVIEW=1 to capture local previews under build/rig-validation. Full Windows scaling and resolution matrix remains unverified.

287 regression tests passed, zero failed or skipped. Desktop type-check, frontend production build, Electron bundle, navigation and receipt checks passed. Existing LiveKit chunk size warning remains. No release.

## RIG-SL-002 · 14 December 2026 · Sensor compatibility and guided validation

Implemented timestamped preflight reporting, model-specific specification display, guided baseline and short-check gates, history and receipt evidence labels, memory fault checks and bounded CPU/GPU development controls. A read-only Electron preflight on the Ryzen 7 5800X and RTX 5060 reported 12 measurements. Independent verification is pending. CPU package sensors and absolute GPU temperature limit were unavailable. Physical CPU, GPU and combined execution remain locked. No physical stress run, tuning, AutoTune or release.

297/297 tests passed including 18 Stability tests. Desktop type-check, frontend production build, Electron bundle, navigation, compatibility report and receipt smoke checks passed. LiveKit chunk size warning remains. See [sensor compatibility and physical validation](rig-stability-validation.md).

## RIG-DI-001 · 14 December 2026 · Driver Intelligence

My Rig → Hardware → Driver Intelligence now includes local device inventory, bounded snapshot retention, deletion, offline Windows update candidates, a curated NVIDIA release reference and official vendor links. Observed changes invalidate adaptive evidence, flag potentially stale tuning profiles and separate Lab cohorts. Guard, receipts and Stability Lab timelines provide context only.

Read-only scan found 127 entries and no exact newer match among five parseable cached offers. No live exhaustive catalog or automated known-issue matching. No actual driver change, stress testing, tuning, AutoTune or publication. 303/303 regressions passed with zero skips. Desktop type-check, frontend production build, Electron bundle and navigation passed. LiveKit size warning and isolated shortcut trace documented in the [Driver Intelligence report](rig-driver-intelligence.md).

## RIG-BENCH-001 · 14 December 2026 · Competitive benchmarking

Optimization Lab supports local competitive reports for closed APX versus eleven candidates. Independent capture, alternating blocks, review gates, workload observations, power-policy restoration checks, variability and negative results are covered in the [implementation report](rig-competitive-benchmarking.md) and [physical guide](rig-competitive-guide.md).

307/307 regression tests passed. Desktop type-check, frontend production build, Electron bundle and Simple/Advanced navigation passed. LiveKit chunk warning and isolated shortcut registration trace documented. Read-only idle preparation and finish matched. Zero physical gameplay pairs. No measured performance advantage, real restoration or continuity claim. No tuning, stress test, AutoTune or release.

## RIG-PROD-001 · 2026-12-14 · Public beta on hold

[My Rig V1 readiness report](rig-v1-production-readiness.md) covers the VRAM fix, telemetry handoff and cleanup, Lab refresh, dashboard and accessibility fixes, artwork validation, walkthrough and local evidence checklist. 312 tests passed, zero skipped or failed. Desktop check, frontend production build, Electron bundle and isolated navigation passed across 13 Simple and 23 Advanced routes. Restart preserved preferences and Rig owners returned to zero. The control census is partial interaction coverage. Physical gameplay, resource, restoration, device lifecycle, protected workload and packaged-build evidence remain open. Tuning and stress testing locked. No release.
