# APX master implementation tracker

## APX-INT-UI-001 · Editorial desktop

[Redesign and validation](apx-intel-editorial-redesign.md). Compact feed, article reader, source details, personalized sections and followed games. Previous INT-010 ingestion is now confirmed with eight Steam feeds, 160 imported and 135 eligible. 478/478 tests, production bundles and 30 offline captures passed. Signed-in redesign acceptance pending.

## APX-INT-010 · Production schema restored, source reviews pending

[Live integration report](apx-intel-live-integration.md). Ten migrations committed atomically. All 38 tables now require authentication. Isolated migration rehearsal ingested 160 real announcements, 135 feed-eligible. Scoped recovery and troubleshooting implemented. 475/475 tests and builds passed. User approved proceeding without a restore point. Live seed awaits APX staff source reviews. Signed-in acceptance outstanding.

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


Baseline reviewed against integration commit `1f26a53`, the working tree, the 103 supplied sections, and the existing Windows validation reports. The supplied attachment ends midway through §103 after “Correct”. The entries below cover the requirements supplied through that line.

**Complete** means the behavior in the section is implemented and directly verified. **Partial** means some requirements in the section are working and additional implementation remains. **Needs refinement** means the main function works and usability or efficiency work remains. **Needs validation** means the implementation exists and important behavior still needs evidence. **Not implemented** means the requested capability is absent. **Blocked** identifies a specific external prerequisite. An evidence item beside a partial section verifies only that item.

> Status is a development assessment. Native remains Experimental.

ST1-005, ST1-006 and ST1-007 are tracked in the [Stage 1 validation report](studio-stage1-005-007-report.md). ST1-005 has synthetic decoded-output evidence; ST1-006 has configuration migration/recovery tests; ST1-007 now has real counters but remains blocked on matched physical gameplay and OBS runs.

## APX Rig Stage 2 — current progress

Implementation readiness is tracked independently from physical/production readiness. Independent Rig software work continues while hardware tests remain pending; no physical capability is marked verified based solely on UI or mocked tests.

| Ticket | Status | Evidence and remaining work |
|---|---|---|
| RIG-ST2-001 System Configuration Audit | Partial | Added a versioned read-only snapshot, Windows scan, active/available power plan and GPU driver inventory, Game Mode/HAGS/Game DVR registry values, app graphics preferences, startup entries, virtual memory, memory pressure, display state, APX resource use, shared storage counters, recorder process checks, power source and reboot-pending checks. Added manual rescan with configuration-change detection and an Advanced > Tools > System audit page. Windows runtime smoke detected the Atlas power scheme, RTX 5060 driver, 17 startup entries and current HAGS/Game DVR values. Supported display-mode enumeration and publisher attribution are explicitly unavailable; Game Mode and several registry values reflect machine configuration but need cross-checking against Windows Settings. Add independent PowerShell permission/error fixtures and broader recorder-process coverage before acceptance. No system changes are made. |
| RIG-ST2-002 Intelligent Recommendation Engine | Partial | Added `src/rig/recommendations.ts` with deterministic advisory rules for available power plans, sustained CPU/memory pressure, measured GPU load and VRAM use, battery state, and unavailable Game Mode state. Integrated goal selection plus evidence, current/proposed configuration, tradeoffs, confidence, permissions, restart, reversibility and verification details into My Rig. Goal and dismissed/intentional recommendation IDs now use validated existing local settings persistence. It never promises FPS gains or applies system changes automatically. Remaining: broader hardware/game-history context and Windows gameplay validation. |
| RIG-ST2-003 Safe Optimization Execution | Partial | Fixed allowlisted executor supports existing power plans and approved current-user Run-key entries. Both require a native confirmation, preserve before-state, verify the result, and expose rollback; unexpected external changes are refused. Tests use mocked adapters; no system change was made during development. APX-only runtime actions remain. |
| RIG-ST2-004 Optimization History and Recovery | Partial | Versioned atomic recoverable local history is bounded to 100 transactions. It records pending/verified/rolled-back/recovery-required states, reconciles interrupted power plan transactions at history read, and restores verified power/startup changes only after checking for external conflicts. Startup recovery treats an ambiguous interrupted disable as recovery-required. Full session restore and Windows crash/reboot fixtures remain. |
| RIG-ST2-005 Startup Application Manager | Partial | Advanced Startup Apps lists current-user Run entries, publisher/executable availability, conservative protected classifications, search and measured-impact-unavailable state. Only recognized optional entries can be changed, through the shared action service and native confirmation; history supports restore. Other startup sources are explicitly out of scope. Needs Windows manual validation of enabled/disabled discovery and recovery. |
| RIG-ST2-006 Intelligent Power Management | Partial | Read-only available/active plan audit, confirmed selection, verification and conflict-safe recovery exist. Goal-based plan recommendations are informational; Game Boost supports separately authorized AC/battery-aware plan transitions pending physical validation. |
| RIG-ST2-007 Dedicated Rig Settings | Implemented; automated validation pending | Existing dedicated settings dialog is part of Rig, backed by the authoritative local Studio settings store, with Apply, Cancel, OK and restore defaults. It controls dashboard/interface/graph/density/temperature/grid/tooltip/background-monitoring preferences. Re-run tests and verify persistence after full desktop restart. |

## Current assignment progress — hardware-first Rig

| Workstream | Implementation | Automated validation | Physical validation |
|---|---|---|---|
| Game library/profile foundation | Partial: local per-game executable associations, Steam installed-game metadata discovery, profile targets, validation, persistence and unique executable process matching are wired into Games. Other launcher discovery and identity validation remain incomplete. | Fresh reconciliation: **189 passed, 0 failed, 0 skipped**. Desktop check and frontend production build pass. | Verify game launch/exit, multiple processes and detection accuracy on Windows. |
| Game Boost execution | Software connected for one supported action, temporary Windows plan selection. See execution validation below. | Transaction and session tests passed. | Live Windows game and recovery validation pending. |
| APX Core resource lifecycle | Partial: focus/minimize state suspends decorative motion, Rig/process polling pauses while inactive unless background monitoring is enabled, and Studio preview/playback pause while hidden. Recording/replay worker paths remain separate. Shared workload coordinator and module isolation are incomplete. | **171 passed, 0 failed, 0 skipped**; desktop type-check and production build passed. | Validate CPU/GPU behavior during game/recording and focus changes. |
| Hardware telemetry and diagnostics | Partial: OS counters plus current NVIDIA driver telemetry, bounded shared history, diagnostics for sustained CPU/GPU/VRAM/RAM/disk and exposed NVIDIA temperature/power throttle evidence. No new hardware SDKs or unsigned drivers. | **171 passed, 0 failed, 0 skipped**; telemetry parser and diagnostic tests included; type-check/build passed. | Verify per-adapter readings against vendor tools; CPU thermal and broad vendor metrics remain unavailable/blocked. |
| FPS and frame-time collection | Optional external PresentMon 2.3.1, Intel signature checked before launch, PID/swapchain-scoped application-present intervals, bounded history, averages, slowest 1%/0.1%, percentiles and >50 ms stutters. Not bundled; `APX_PRESENTMON_PATH` or the detected RTSS provider is required. | Fresh full suite **189 passed**, including PresentMon header/parser/PID tests, CSV comparison and timing-control checks. Desktop check and frontend build pass. | Provider smoke ran against a non-rendering control. Live game data, per-title coverage and anti-cheat compatibility remain unverified. |
| Game Boost performance comparison | Paired capture protocol and offline CSV tool prepared. | Synthetic comparison passed. | Matched physical runs pending. |
| Manufacturer integration | Research completed; see [hardware integration research](apx-rig-hardware-integration-research.md). Tuning controls remain disabled. | N/A | License, packaging, compatibility and recovery review required before adoption. |
| Stage 4 integration / Stage 5 resource foundations | Partial foundations only: resource lifecycle hooks are in place, but no shared ResourceCoordinator/background scheduler or session history contract is complete. | Regressions to be checked fresh. | Overhead and sustained workload measurements pending. |

### Game Boost execution validation — 2026-12-12

Recovered SSD worktree at `050053d`, with pre-existing local work preserved. `git fsck --full --no-dangling` exited 0. Earlier recorded final was **187 passed**; this reconciliation rerun passed **189 passed, 0 failed, 0 skipped** via `node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs`. `npm run desktop:check` and `npm run build` passed after the UI reconciliation. No packaging, publishing or release.

- Execution and recovery use the existing allowlist and verified Windows plan transaction. Native consent can authorize a specific plan transition and game configuration for later eligible sessions. Auto-start alone grants monitoring only. No clock, voltage, startup or driver adjustments. Tests include consent, revalidation, serial sessions, overlap, exit during verification and simulated restart with the transaction service and a mock Windows adapter.
- Selection requires AC for CPU-driven performance changes or battery for the efficiency goal. Sustained CPU, GPU, VRAM, memory, disk and temperature pressure are suspected limitations. Driver-reported throttle states are confirmed observations. Missing or competing evidence can skip execution.
- Simple Games shows activation, goals, detection, results and restoration state. Advanced adds plan control, CPU/GPU and frame graphs, observations, overhead and restoration history. Frame capture is opt-in. Intel-signed PresentMon 2.3.1 started against a non-rendering process and stopped without a remaining APX ETW session. Live game frame capture remains unverified.
- Minimal Footprint Mode uses background identity polling and shared telemetry. The isolated Windows worker returned 28 samples in 30.4804924 seconds on 16 logical CPUs, consuming 0.265625 CPU-seconds with 85.58984375 MiB final working set. Node harness CPU time was 0.063 seconds. These measurements exclude the rest of APX.
- [Physical validation and benchmark procedure](rig-game-boost-validation.md) includes matched APX-closed runs and a tested CSV comparison tool. Real game detection, plan changes and restoration, crash recovery, anti-cheat compatibility, workload continuity, dashboard interaction and full-app overhead remain pending. No system settings were changed and no performance improvement is claimed.

### Game Boost V1 feature reconciliation

| Capability | Status in the current implementation | Remaining limitation |
|---|---|---|
| Optimization Lab | Partial: Configuration recommendations provide measured evidence, tradeoffs, dismiss/intentional state, native confirmation and transaction history. The section is now labeled Optimization Lab. | No isolated benchmark sandbox; review is limited to existing supported actions. |
| Performance Target | Implemented as global and per-game performance-goal selectors, now labeled as targets. | Goal presets only; no numeric FPS or frame-time target. |
| Optimization Memory | Implemented: explicit consent persists the exact plan transition and profile/game identity. Profile changes, disabling auto-start, or disabling plan proposals invalidate that grant. | Limited to one reversible Windows power-plan action; no learned hardware settings. |
| Frame Guard | Partial: recent telemetry, power source, competing pressure, throttle flags, overlap, process-feed freshness, and profile consent gate execution. Live results identify confirmed and suspected conditions. | A conservative action gate, not an FPS limiter or realtime frame-protection mechanism. Coverage depends on available providers. |
| Performance Receipt | Partial: session results retain the action, restoration status, PresentMon data when available, pressure observations, hardware samples and APX process averages. | No causal before/after claim; values remain unavailable when providers are absent. |
| Adaptive Performance Engine | Partial: explicitly granted exact-plan transitions can be re-evaluated and repeated for eligible sessions, then restored. | One reversible power-plan action only; no hardware tuning, numeric target tracking or measured gain. |

Reconciliation note: the earlier 180-test/no-provider response did not inspect the latest uncommitted files. Current `main` at `050053d7` has the 2.3.1 PresentMon integration, tests and validation records; the fresh suite is 189/189. `git worktree list` and searches of the Codex worktree/recovery locations found one APX checkout, not separate divergent worktrees. The active source work remained uncommitted and was preserved.

### Workspace recovery — 2026-12-12

Development continues in the recovered SSD workspace; the failing `X:\APX-Dev` checkout was not modified during recovery. The original uncommitted tree was overlaid onto a new checkout from the remote mirror at commit `050053d7cdaeb6a16fc744eda86416e4b51d1b93`. SHA-256 comparison verified all 438 sampled source/config files in the source manifest against the recovery copy and recovered worktree. The original X: Git object database contained an unreadable/corrupt object, so Git metadata was restored from the remote mirror; two unchanged files could not be independently hashed from X: but are present from the matching commit. See the recovery directory manifest and patch for evidence. No changes were pushed or released.

## Studio production workspace follow-up

| Phase | Status | Evidence and remaining work |
|---|---|---|
| 1. Workspace | Partial | Simple, Guided, and Advanced use existing settings IDs. Recording and production dock visibility persists independently of collapse and size. Performance Statistics reports existing recorder counters. Verify responsive layouts and mode switches during active desktop sessions. Preview retains its separate playback toggle. |
| 2. Scenes | Needs validation | Compatibility composes the primary capture with additional camera, image, and text layers. Preview selection, moving, eight resize handles, crop, rotation, and the numerical inspector use the same logical canvas geometry as the recording. Scene settings now persist in the authoritative versioned Studio configuration with backup and migration. Physical camera routing, desktop restart, and live replay still require validation. General video-file layers, snapping, guides and scene undo/redo remain. |
| 3. Audio | Partial | Compatibility mixes simultaneous input devices and shared system audio into one track with persisted per-device gain and mute, measured peak and RMS, a clipping indicator, and a disconnect notice. Device activation is session-scoped. Application audio, isolated Compatibility tracks, per-source monitoring and DSP, sync offsets, and independent Editor mixing/export remain. Native already records supported WASAPI streams and needs physical validation. |
| 4. Configuration | Partial | Compatibility checks MediaRecorder format support before applying recording constraints. Existing output, destination, replay and Native remux settings remain. Vendor encoder probes and selection, HEVC, AV1, MKV, rate control, presets, keyframes, filename templates, sample rate and track assignment remain. |
| 5. Adaptive configuration | Partial | Existing automatic and manual profiles remain. Verified vendor encoder, live GPU utilization and storage-aware recommendations remain. |
| 6. Studio Guard | Partial | Workspace exposes elapsed time, recorded bytes, storage availability, native frame/sample rates and encoder counters, plus Compatibility compositor FPS, source frame callbacks, missed input frames and draw cost. Native/system/app CPU and system/app memory are available where Windows supplies them. Compatibility encoder FPS, GPU utilization/memory, measured A/V drift and physical overload validation remain unavailable or unverified. |
| 7. Reliability | Needs validation | Existing recovery, replay, Library and Editor paths retained. Physical reconnects, multi-hour sync, disk exhaustion, live scene switching, isolated track export and matched OBS testing remain open. |

### Next Generation Recording Experience

The implementation order in the follow-up brief puts interactive source composition and preview-to-output verification in P0. The current implementation extends the Compatibility recorder and leaves the Native Experimental worker unchanged.

| Workstream | Current state |
|---|---|
| P0 composition and Studio interface | Playable local implementation. A 60.01-second Electron WebM test combined a primary feed, webcam fixture, and cropped, rotated handcam fixture at 640 × 360 and a 30 FPS target. All five sampled points matched exactly between live preview and decoded recording. A separate Electron test verified pointer capture and dragging at 125% zoom, eight handles, aspect-preserving resize, locked-source protection, and deselection. Fixture feeds were generated locally. These tests provide no physical camera, sustained gameplay, or performance benchmark results. |
| P0 audio, reliability, and benchmarking | Compatibility uses a single mixed audio track. Native has an existing WASAPI multi-stream path. A separate Electron fixture ran the normal Compatibility recorder with three sources, decoded the saved replay while the session continued, decoded the final recording, and confirmed the preview remained active after stopping. Independent Compatibility tracks, full app restart with physical devices, replay beyond its current Compatibility window, and matched OBS benchmarks remain. |
| P1 Adaptive Capture, profiles, Guard 2.0, Moments, and preflight | Existing recommendations, hardware probes, highlights, replay, and Guard remain. This composition increment adds disconnected-camera and unreadable-image checks. The requested benchmark, game-profile lifecycle, expanded diagnostics, and session-aware flows remain. |
| P2 MultiTrack, Creator Format, audio intelligence, privacy, and background jobs | Dedicated independent source encoding, additional framing/export, privacy workflows, and persistent job management remain. |
| P3 Squad Capture, presets, and local sharing | Multi-device capture, synchronized multi-perspective editing, preset exchange, and authorized peer-to-peer media transfer remain. |

## Studio Editor

| § | Requirement | Status | Evidence and remaining work |
|---|---|---|---|
| 1 | Project objective | Partial | Desktop and web share the application shell. Cross-workspace completion and release validation remain open. |
| 2 | Existing baseline | Complete | Audited the integration commit, current files, automated tests and Windows reports. Retained the existing engines, data stores and project model. |
| 3 | Editor philosophy | Needs validation | Non-destructive model and offline export exist. Verify representative editing, playback and export workloads. |
| 4 | Workspace architecture | Partial | Full-width timeline, resizable panels and narrow-window panels exist. Persist panel visibility and verify navigation modes and responsive layouts. |
| 5 | Project management | Needs validation | IndexedDB lifecycle, source relinking, and per-project view restoration are implemented. Electron reloaded the last project at the saved zoom and playhead with the relinked file. Verify full desktop restart and broader media types. |
| 6 | Media library | Partial | Existing recordings and external video/audio/images can be imported with asynchronous previews. Add deeper metadata, availability and source relinking. |
| 7 | Multitrack timeline | Partial | Video, linked source mix, music and text lanes exist. Independently editable embedded tracks and general track add, reorder, solo, gain and height controls remain. |
| 8 | Audio waveforms | Partial | Editor lists and independently inspects real embedded streams. Windows verified both streams in a Native recording and separate silence/tone peaks of 0 and 0.128 in a controlled MP4. Timeline lanes still use the current mix. Multi-hour profiling and per-track editing remain. |
| 9 | Audio editing and mixing | Partial | Clip gain/fades, linked movement and mute are implemented. General independent stream mixing, track gain/solo, crossfade curves and preview/export parity remain. |
| 10 | Timeline editing | Needs validation | Split, trim, linked selection, drag, duplicate, deletion/ripple and undo/redo exist. Verify frame accuracy and linked operations in the desktop UI. |
| 11 | Magnetic snapping | Partial | Clip/marker targets, guide, eight-pixel threshold, Alt bypass and magnet toggle exist. Verify all target types and add hysteresis or adjustment where justified. |
| 12 | Transitions and crossfades | Partial | Overlap-driven video crossfade, fade-to/from-black and transition bands exist. Transition inspector workflow, audio crossfades and broad parity remain. |
| 13 | Sequence markers | Partial | M creates an Editor marker in the Windows fixture. Project persistence, rename, delete and color exist. Marker list, notes and keyboard guard cases need verification or implementation. |
| 14 | Recording highlights in Editor | Partial | Native markers reached Editor. Source-relative mapping, selection, range edits and project-only edits exist. Dedicated versioned IDs for all legacy marks and full flow verification remain. |
| 15 | Highlight clip creation | Partial | Range clamps and per-highlight ranges exist. Global defaults and preservation of independently editable audio in export remain. |
| 16 | Montage assembly | Needs validation | Selected highlight ranges can populate the existing sequence. Verify chronological order, overlap policy, edits, audio and export end to end. |
| 17 | Timeline navigation | Partial | Wheel now pans without seeking. Windows verified zoom and playhead after reload. The viewport offset is saved per project. Further zoom-to-selection, auto-follow and track height checks remain. |
| 18 | Editor toolbar | Needs refinement | Core edit, zoom and marker controls exist. Review shortcut tips, secondary actions and small layouts. |
| 19 | Preview and playback | Partial | Playback, frame step, timecode and preview scale controls exist. Adaptive source-quality selection, loops/fullscreen and measured seek responsiveness remain. |
| 20 | Contextual inspector | Partial | Clip, project and text controls exist. Full crop, transition and marker properties and playback/export agreement remain. |
| 21 | Content creation | Partial | Titles, reframing, music, highlights and aspect ratios exist. Verify end-to-end output and expose speed controls only when supported. |
| 22 | Export architecture | Partial | Offline frame plans, accelerated exact paths and original stream copying have tests. Effects, transitions and multitrack audio parity and matched throughput need work. |
| 23 | Unattended export | Needs validation | Destination validation, safe finalization, progress and result actions are implemented. Verify continued export across navigation and minimization and on failure. |
| 24 | Editor performance | Partial | Visible-window clip rendering and bounded filmstrip/waveform caches exist. Hidden workload coordination, proxy support and long-media profiling remain. |

## Studio Recording

| § | Requirement | Status | Evidence and remaining work |
|---|---|---|---|
| 25 | Recording philosophy | Needs validation | Both engines and capture-to-edit flow exist. Matched OBS and gameplay overhead remain unmeasured. |
| 26 | Foundation architecture | Partial | Simple, Custom and Advanced share the capture service and were switched in the Windows workspace fixture. Verify switching during active sessions and capability parity. |
| 27 | Simple foundation | Partial | Preview, source picker, recording controls, replay, highlight and warnings exist. Native audio device selection, meters and preflight depth remain. |
| 28 | Custom foundation | Partial | Compatibility scene and composition controls exist. Additional sources, routing, transitions and native composition remain limited. |
| 29 | Advanced foundation | Partial | Configurable docks and supported output settings exist. Native presets, other codecs, rate control and routing remain limited. |
| 30 | Workspace customization | Partial | Resizing, visibility and device layout persistence exist. Independent foundation layouts, panel reordering and reset coverage remain. |
| 31 | Native worker architecture | Partial | Trusted IPC, separate WGC/D3D11 worker and small binary previews exercised. Multisource native composition and renderer-lifecycle stress remain. |
| 32 | Engine selection | Partial | Automatic uses Compatibility. Explicit Native Experimental selection was verified. Encoder identity and fallback policy need fuller validation and reporting. |
| 33 | Capture sources | Partial | Window and monitor recording were verified. Compatibility sources cover webcam and composition. Physical reconnection, multi-display and fullscreen remain unverified. |
| 34 | Scene and source management | Partial | Device-persisted Compatibility scenes, layer ordering, visibility, lock and transforms exist. Direct Native scene composition, filters and transitions remain. |
| 35 | Audio acquisition and routing | Partial | WASAPI system and microphone streams were decoded separately in prior Windows tests. Independent voice, persisted endpoint selection, reconnection and preservation through all Editor/export flows remain. |
| 36 | Audio mixer | Partial | Compatibility mixer operates on live inputs. Native meters, explicit routing and advanced signal processing are incomplete. |
| 37 | Hardware encoding | Partial | Media Foundation hardware transform confirmed on RTX 5060 by recording and calibration. Specific provider and adapter identity, other vendors, HEVC, AV1 and software fallback reporting remain. |
| 38 | Recording quality | Partial | Compatibility supports automatic/manual resolution, fps and bitrate. Native uses fixed H.264 settings. Presets, selectable rate control and all next-session workflows remain. |
| 39 | Recording state and controls | Partial | Native clock, pause/resume, finalization, replay and highlight tested on short fixtures. Guard preflight and timing across both engines need fuller coverage. |
| 40 | Crash resilience | Partial | Fragmented MP4, forced worker termination recovery, standard MP4 remux and recovered markers have Windows evidence. Physical disk exhaustion and interrupted remux/restart variants remain. |
| 41 | Recording storage | Partial | Windows Capture verified that Native writes directly to a chosen, write-tested folder without prompting again. Compatibility keeps the local Library recording, copies it to the selected folder on finalization, and checks space on the profile volume before starting. Independent destinations and active disk-full validation remain. |
| 42 | Instant replay | Partial | Compressed rolling replay during recording shares the native encoder and is verified in the recovery fixture. Standalone Native replay, all supported durations and long-run validation remain. |
| 43 | Recording highlight marking | Needs validation | Windows Native fixture saved three separate media-clock marks from Studio, interactive overlay and global hotkey. Confirmations followed persistence. Earlier tests covered recovered markers. Validate the same three entry points across Compatibility sessions. |
| 44 | Session recap | Not implemented | Save notification and Library metadata exist. A recap with replay count and direct actions is absent. |
| 45 | APX Overlay | Needs validation | Passive click-through, synthetic foreground behavior, HUD sleep and confirmation rendering have Windows evidence. Validate with a real call, gameplay and more capture paths. |
| 46 | Overlay customization | Needs validation | Native edit preview opens on demand, updates live and closes on Done or navigation. Existing presets, privacy and example controls remain. Verify secondary displays, scaling and physical drag. |
| 47 | Do Not Disturb | Needs validation | Manual/timed, recording quiet mode and synthetic automatic gaming DND are tested. Real incoming calls and social delivery duplication need validation. |
| 48 | Studio Guard | Partial | Source/space checks, live counters, interruption and pressure events are implemented. Per-device preflight, true capture/encoder rate presentation and physical failure drills remain. |
| 49 | Library integration | Partial | Native finalization produces an editable Library item. Editor can relink the original source while retaining clip IDs and highlights. Add direct Library relinking and fuller metadata and folder actions. |
| 50 | Local and cloud policy | Blocked | Full recordings stay local. Existing clip uploads are distinct. Temporary private synchronization and retention require an approved policy and backend lifecycle. |

## My Rig and Adaptive Engine

| § | Requirement | Status | Evidence and remaining work |
|---|---|---|---|
| 51 | Hardware-aware behavior | Partial | Deterministic Compatibility recommendations and Gameplay Mode affect Studio. Broader adaptive behavior remains. |
| 52 | Shared services | Partial | Studio manager owns hardware, settings and storage, with shared recommendation logic. Consolidate remaining workload and audio selection paths as their features are implemented. |
| 53 | Hardware detection | Partial | Fixture detected 8 physical/16 logical cores, GPUs, a 240 Hz display, three volumes and 11 WASAPI endpoints. VRAM, driver-specific classification, HDR, GPU engine load, battery and current capture adapter remain incomplete. |
| 54 | Verified capabilities | Partial | H.264 calibration differentiates supported, verified, active, failure and unavailable states. Cache uses OS, adapter driver, worker and app identity. Broader capability and failure-reason coverage remains. |
| 55 | First-launch configuration | Partial | Compatibility and deterministic automatic output are safe defaults. Manual output remains selected until explicitly changed. A first-launch recommendation summary and automation modes remain. |
| 56 | Adaptive recording recommendations | Partial | CPU, memory, Chromium capability, display and chosen source shape Compatibility output. Recommendations for encoder, audio, preview, container and storage require further implementation. |
| 57 | Adaptive replay | Partial | Estimated bitrate, audio and container overhead are shown. Resource-based duration recommendations and validation across replay modes remain. |
| 58 | Adaptive Editor | Partial | Preview sizing, hidden preview handling and waveform queue limits exist. Adaptive decoding, thumbnails, proxies and export coordination remain. |
| 59 | Adaptive storage | Partial | Measured volumes, chosen-folder capacity and duration estimates are shown. Independent destinations, storage speed and recommendation policies remain. |
| 60 | Global performance profiles | Partial | Profiles alter Compatibility output; Gameplay Mode restricts local waveform work. Application-wide services need distinct verified policies. |
| 61 | Workload coordinator | Partial | My Rig tracks capture, replay, voice, overlay, export and calibration. Waveform limits affect real FFmpeg jobs. Add remaining workload reporting, sustained pressure response and bounded concurrency tests. |
| 62 | Gameplay awareness | Partial | Manual Gameplay Mode and documented foreground recognition exist. Recognition is limited to supported games while automatic DND is enabled. Per-game configuration remains. |
| 63 | Calibration | Partial | Optional cancellable bounded H.264 test encoded 300 frames and decoded output on local Windows. Decoder, storage throughput, preview tests and cancellation/pressure drills remain. |
| 64 | Apply recommendations | Partial | Configuration applies Balanced to actual Studio device settings; rollback restored manual output in a Windows fixture. Individual recommendations and broader preview/storage policies remain. |
| 65 | My Rig workspace | Partial | Simple/Advanced, dedicated local settings and dashboard customization remain in the existing workspace/store. Added bounded graphs for CPU, memory, GPU, VRAM, encoder, GPU temperature, disk and network; graph settings persist across restart. Telemetry uses Windows performance counters and NVIDIA driver telemetry where available; unsupported metrics remain unavailable. Fresh automated validation is recorded in the [Rig Stage 1 tracker](apx-rig-stage1-tracker.md). CPU sensor coverage, broader adapter support, physical validation and overhead measurements remain open. Feedback DB migration remains a separate infrastructure blocker. |
| 66 | Device persistence/history | Needs validation | Capture profile, manual output and Gameplay Mode use local settings and bounded atomic history. Apply and rollback verified; full restart and hardware-change tests remain. |
| 67 | Monitoring overhead | Partial | Rig provider processes start only while the workspace is visible or background monitoring is enabled, and stop on navigation, opt-out or application quit. On this PC, limiting wildcard counters to relevant GPU engine classes reduced measured collector CPU from 2.953% to 0.277% and counter intervals from 1.847 s to 1.056 s; NVIDIA updated at 1.012 s. The requested mode-by-mode CPU/GPU/memory comparisons and renderer/native-worker attribution remain unmeasured; see the [Rig Stage 1 tracker](apx-rig-stage1-tracker.md). |
| 68 | Hardware privacy | Needs validation | Hardware queries use local APIs and avoid serial numbers/MACs. Audio endpoint IDs are used only in the worker. Review diagnostic exposure and device isolation. |
| 69 | Future optimizer foundation | Partial | Device config and deterministic recommendations provide extension points. Common structured recommendation/reversibility metadata remains. System-wide optimizers are excluded. |

## Settings and experience

| § | Requirement | Status | Evidence and remaining work |
|---|---|---|---|
| 70 | Settings philosophy | Needs refinement | Dedicated shell and shared surfaces exist. Some category forms still need consistent rows and responsive treatment. |
| 71 | Workspace architecture | Needs validation | Grouped scrollable navigation, category icons, independent scroll, motion and responsive drawer exist. Keyboard, compact sizes, reduced motion and active-session coverage remain. |
| 72 | Information architecture | Partial | Existing account, experience, gaming, Studio and desktop categories are routed. Voice & Video and Editor & Export need supported connections. Cloud, billing and updates require backing services. |
| 73 | My Account | Needs validation | Real profile images and banner, name, masked email, verification and route links are wired. Signed-in visual review and existing badges integration remain. |
| 74 | Security | Partial | Password and MFA routes and TOTP management exist. Session management, supported recovery and password flow validation remain. |
| 75 | Privacy | Partial | Existing presence and streamer privacy paths remain. Broader visibility and permissions require corresponding enforcement. |
| 76 | Appearance | Needs refinement | Theme, accents, outlines, materials and background have actual preferences and draft preview. Signed-in persistence, density integration and visual checks remain. |
| 77 | Navigation | Needs validation | Three navigation modes and miniatures exist. Prove calls, playback, recording and export survive changes and check edge reveal during drags. |
| 78 | Notifications | Partial | Desktop categories and DND share delivery policy. Verify incoming calls/mentions and remove ineffective categories until services are connected. |
| 79 | Accessibility | Needs validation | Keyboard controls, contrast, text size, motion and material choices exist. Test keyboard-only operation and actual system accessibility modes. |
| 80 | My Rig settings integration | Partial | Settings and dedicated My Rig consume the same data and controls. Unified link and automation policy remain. |
| 81 | Performance settings | Partial | Compatibility profiles, Gameplay Mode and metrics exist. Adaptive Editor, interface settings, background policies and synchronization remain partial. |
| 82 | Voice & Video | Partial | Communication components have working in-call controls. A dedicated device settings route, playback/mic test and shared persistence remain. |
| 83 | Overlay settings | Needs refinement | Desktop live editing and sample feedback verified. Finish section hierarchy and cross-links. |
| 84 | Keybinds | Partial | Rebindable global registry and Editor-local marker/snapping exist. Grouping, broader Editor and navigation actions and pause/resume binding remain. |
| 85 | Press-to-bind | Needs refinement | Live listening, Escape, conflict rejection, clear and reset exist. Improve keycap display and listening feedback. |
| 86 | Conflicts and persistence | Complete | Prior Windows fixture tested real rebound highlight and replay accelerators, rejected a collision without removing the working key and reloaded saved registrations. |
| 87 | Recording settings | Partial | Supported engine, output, audio, remux and destination controls exist. Expand section-level source, preview and recovery settings as services support them. |
| 88 | Replay & Highlights | Partial | Buffer duration, estimate and links to shortcuts/confirmations exist. Global pre/post defaults and independent replay destination remain. |
| 89 | Editor & Export | Partial | Project and local Editor controls exist. Central Settings route and inheritance rules remain. |
| 90 | Storage | Partial | Measured capacity, recording folder selection, open-folder action and disconnected states exist. Independent destinations and safe cache management remain. |
| 91 | Cloud settings | Blocked | Temporary sync, usage and expiration require backend support and an approved policy. |
| 92 | Desktop, updates and support | Partial | Version, tour and existing support flows exist. Startup/tray/update preferences and applicable support links remain. |
| 93 | Search | Needs refinement | Category aliases and supported indexed controls have descriptions and deep links. Windows verified that Enter opens and highlights the Recording control and focuses its select. Extend coverage to the rest of Settings. |
| 94 | Preference ownership | Needs validation | Account-backed preferences and device-local capture/overlay/keybind stores are identified. Verify migrations, restart, account switching and correction of stale state across workspaces. |
| 95 | Shared design | Needs refinement | Shared tokens and key surfaces are wired. Control density and visual consistency need a full application pass. |
| 96 | APX Glass | Needs refinement | Original translucent surfaces and previews are implemented. Visual consistency and compositing cost need review. |
| 97 | Material modes | Needs validation | Glass, Standard and Performance modes share application components. Verify equivalent functionality and persistence. |
| 98 | Motion | Needs refinement | Category transitions and reduced-motion CSS exist. Binding/saving interactions and visual acceptance need work. |
| 99 | Adaptive UI performance | Partial | Hidden previews stop and Performance material removes decorative effects. Formal resource-linked policies and measurements remain. |
| 100 | Workspace continuity | Needs validation | Persistent shell and separate Native worker support continuity. End-to-end navigation during recording/replay, voice, screen share and export needs dedicated tests. |

## Release and validation

| § | Requirement | Status | Evidence and remaining work |
|---|---|---|---|
| 101 | Native release gates | Blocked | Short physical Windows tests, crash recovery and synthetic focus/capture exclusion exist. Requires real sustained gameplay, long A/V sync, physical monitor and microphone reconnect, disposable disk-full testing and fullscreen/multi-monitor coverage. |
| 102 | Matched benchmarks | Blocked | Requires repeatable game runs with no recorder, OBS and APX under matched settings. No relative FPS/overhead claim has been made. |
| 103 | Editor acceptance | Partial | Capture → Library → Editor, marker and two distinct stream waveforms tested. Editor relink and renderer reload verified with project, zoom, playhead and relinked playback. Full restart, independently editable streams and export parity remain. The supplied text ends during this section. |

## Evidence and checkpoint order

### Scene composition and input latency addendum

| Sections | Status | Audit |
|---|---|---|
| 1–3, 40 | Partial | Reuse Capture docks, foundations, shared settings, Glass and Focus Mode. Advanced recording workflow exists, but Native has one input and Simple has limited scene controls. |
| 4–6 | Partial | Compatibility offers a display, window or camera as its base input, plus text. Zoom and fullscreen exist. Independent canvas formats, a categorized picker and simultaneous visual sources remain open. |
| 7–13, 16–17, 24–26 | Partial | Compatibility supports dragging selected layers, basic scale, symmetric crop and grayscale. Drag reads preview geometry once and applies transient changes at most once per animation frame, committing scene state on release. Advanced transforms, handles, guides, undo and grouping remain open. |
| 14–15, 19, 22–23 | Partial | The ordered layer model, visibility and locks, scene creation/rename/duplicate and local persistence already exist. Scene normalization and full reorder/selection interactions need work. |
| 18, 20–21 | Not implemented | Simultaneous cameras, live scene switching and dual preview/program mode require additional capture-session and compositor support. |
| 27–32 | Partial | Native uses WGC and D3D11 for single-source capture. Compatibility canvas feeds preview and recording when composition is required. Native composition, validated live updates and multi-input frame timing remain open. |
| 33–38 | Partial | Reuse WASAPI, Compatibility mixing, replay, highlights, My Rig and Studio Guard. Multi-input routing, disconnect behavior and compositor-specific telemetry remain open. |
| 39 | Needs validation | Lightweight Native preview, state polling and background waveform limits exist. Windows verified Compatibility kept its live source after Stop and Native showed changing frames from the same window after the recording finalized. Native idle preview uses a separate capture-only WGC worker capped at four fps. Matched gameplay/OBS measurements, input-to-display latency instrumentation and long multi-camera tests are outstanding. |

- [Windows capture and recovery validation](studio-native-recording-implementation.md)
- [Overlay and shortcut validation](gaming-overlay-validation.md)
- [Settings, My Rig and Studio validation](settings-rig-studio-validation.md)
- [Editor design and completed work](studio-editor-overhaul.md)
- [Export paths and limits](studio-native-export-audit.md)

1. Commit the audit and verify the current tree with the renderer build, Electron type check, unit suite and Windows fixture.
2. Finish and validate multistream waveform inspection without changing existing playback or export behavior. Close any reliability regressions and checkpoint.
3. Follow the tracker for remaining Editor, capture, adaptive and Settings implementation. Run regressions after each phase and update the evidence for every changed section.
4. Double-check the whole tracker against behavior and recorded validation before publishing. Web deployment and the Windows release are separate release paths. A successful web deployment cannot validate or ship Native recording.

### RIG-ADV-001 — Optimization Lab

- Implementation — Dedicated Games-adjacent workspace, repeatable manual baseline and individual plan trials, warm-up and timed PresentMon windows, local snapshots, review, cancellation and journal recovery.
- Automated validation — Capture windows, mismatches and validation passed, along with desktop check and build.
- Physical validation — Pending game, cancellation and Windows restoration checks.

### RIG-ADV-002 — Performance Target

- Implementation — Global FPS/objective default persists in the authoritative local Studio settings; existing per-game target values remain overrides, and missing values inherit the global target. Per-game and Lab controls support refresh, uncapped, consistency, power efficiency and balanced objectives. Lab snapshots the temporary objective, criteria, display ID and refresh rate, and rejects comparisons with mismatched objectives/displays. PresentMon summaries record valid/expected duration, coverage, invalid intervals, interruptions, sufficiency and measurement quality. FPS results use valid present time only. Simple status uses a 30-second rolling window with a 5-second transition hold. No frame cap or graphics setting is changed.
- Automated validation — Fresh full suite: 215 passed, 0 failed, 0 skipped. Added coverage for global preference defaults/validation, legacy profile inheritance and override preservation, objective-specific scoring, missing power telemetry, monitor selection/fallback, Lab objective mismatches, measurement coverage/interruption accounting and status hysteresis. Desktop type-check, frontend production build and Electron bundle build pass.
- Physical validation — Pending Windows multi-monitor game/display association and refresh matching, PresentMon coverage/interruption behavior during real gameplay, GPU power sensor comparison, and balanced/consistency status validation against gameplay. Automatic game-window-to-monitor association is unavailable; the user must select a display when multiple displays are connected. Statistical confidence in an optimization benefit is not inferred from target tracking; Lab paired-trial uncertainty remains separate.

### RIG-ADV-003 — Optimization Memory

- Implementation — Local versioned evidence is stored separately from Lab runs and optimization authorization. The Lab integration ingests only opt-in, accepted, applied, verified-restoration comparisons; hardware/display changes retain old evidence as requiring revalidation. My Rig includes filters, per-record delete, confirmed clear, sanitized export and links to source Lab runs. Regressions can be flagged before repeating the same action only for an exact matching fingerprint within 30 days. No optimization action is executed from this feature.
- Automated validation — Classification/objective evidence, coverage and restoration gates, malformed records, duplicate upsert, invalidation, backup recovery, deletion/clear, privacy export and unsupported power data tests pass. Full regression suite: 228 passed, 0 failed, 0 skipped. Desktop type-check, frontend production build and Electron bundle build pass.
- Physical validation — Pending repeated comparable Windows Lab runs and verification of driver/game/display/configuration change invalidation. Sample-count labels are not formal statistical confidence estimates; no demonstrated user-specific benefit is claimed.

### RIG-DISC-002 — Game Discovery Completion · 2026-12-12

- Implementation — Manual local registration supports executable selection, install folders, Windows shortcuts, drag/drop executable validation, custom name/artwork, primary and associated executable paths, editing, and install-path repair. Discovery validates filesystem metadata and never runs an unknown binary. Deep Scan supports selected/configured multiple volumes and folders, bounded depth/count, exclusions, progress, pause/resume/cancel, candidate review, and pauses around active Game Boost/recording/replay workloads. Live candidates use the existing process-monitor snapshot and explicit game identities only; add/dismiss/ignore are available. The Games library has grid/list, search, sorting, launcher filtering, installed/unavailable registrations and profile actions. Local discovery preferences persist. Existing memory evidence is retained while inventory, supported system settings, or executable metadata changes mark affected evidence stale through refresh events.
- Launcher support — Steam and Epic are supported adapters. Ubisoft Connect is partial: checks the documented default installation location and returns candidates for user review; alternate locations require manual registration/Deep Scan. Riot is partial: checks known Riot-published default executable locations for listed games; custom installations require manual registration/Deep Scan. Battle.net, EA App, Xbox/Game Pass, Rockstar, GOG Galaxy and Minecraft Launcher remain explicitly unavailable because no validated metadata adapter is implemented. No proprietary/private launcher database is parsed.
- Automated validation — `node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs`: **234 passed, 0 failed, 0 skipped**. `npm run desktop:check`: passed. `npm run build` (TypeScript + Vite): passed; existing >500 kB `DirectVoiceControl` chunk warning remains. `node scripts/build-electron.mjs`: passed.
- Physical validation — Pending Windows confirmation of shortcut resolution and drag/drop, actual Steam/Epic libraries on multiple disks, Ubisoft/Riot paths and installed candidates, volume disconnect/failure behavior, gameplay/recording scan suspension, process candidate precision, and memory invalidation after real driver/game updates. No physical launcher validation is claimed.

### RIG-DISC-001 — Universal Game Discovery

- Implementation — Quick Scan reads Steam libraries and Epic `.item` manifests, verifies installations and in-root executable candidates, assigns stable installation IDs, preserves separate installs, and requires user review. Deep Scan is user-initiated through a native folder picker, bounded to 3,000 directories by default (maximum 10,000, depth 5 by default), skips common protected directories and links, reports progress, supports cancellation, and only returns candidate folders with corroborating game markers plus executables. Games workspace reports adapter capability. Other launchers are explicitly unsupported with reasons.
- Automated validation — Parser, traversal rejection, duplicate/multiple-install behavior, mocked Steam/Epic discovery, unsupported platform state, corroborated Deep Scan candidates and cancellation are covered. Full regression suite: 228 passed, 0 failed, 0 skipped. Desktop type-check, frontend production build and Electron bundle build pass.
- Historical status — This was the DISC-001 baseline. Requirements and current support are superseded by the RIG-DISC-002 entry below.
- Physical validation — Confirm Steam/Epic manifests and multiple-drive libraries on Alex's PC; unsupported launcher formats remain unvalidated and are not represented as supported.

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

## APX-INT-001 · 2026-12-14 · Intelligence Foundation

[Intel tracker and deployment guide](apx-intel-implementation-tracker.md). Existing /intel placeholder replaced with a lazy personalized feed and authorized source management. Added a shared 15-game registry, protected Supabase migration, Steam worker and scheduler template. Local live validation wrote 160 records from eight feeds to a temporary database. Seven other games have reference links only. 319/319 regression tests, desktop type-check, frontend build and Electron bundle passed. Hosted integration and authenticated UI validation remain pending. No deployment, AI processing, publication or release.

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

## APX-LIB-001 · Unified Game Library and Discovery

Local checkpoint based on 20f7e74. Added Game Library under Discover using Rig discovery and preserved profile IDs. 408/408 tests, desktop and handler checks, frontend and Electron builds and interactive fixture checks passed. A physical scan found three Steam folders. Wider launcher coverage and live workload checks remain open. [Library tracker](apx-game-library-implementation-tracker.md) · [Validation report](apx-game-library-foundation.md). No launch or release.

## APX-LIB-002 · Game launching and execution

Implemented locally with Steam and confirmed standalone Windows adapters, native confirmation, installation choice, bounded Rig lifecycle monitoring and local activity history. 417/417 tests, both type-checks, both builds and isolated UI tests passed. Read-only Windows preflight verified the running Steam client and protocol registration. No real game launched. Physical gameplay, client transitions and protected-workload validation remain outstanding. [Report and supervised procedure](apx-game-library-launching.md). LIB-003 has not started.

## APX-LIB-003 · Individual Game Hubs

Local implementation on 2026-12-18. Eight destinations, shared game-specific reads, contextual return links, reusable cards and four presentation presets. Final 423/423 tests passed after an intermittent existing Rig fixture failure. Desktop and server checks, both builds and isolated interaction tests passed. [Report and physical checklist](apx-game-library-hubs.md). No real games launched. Supervised gameplay, authenticated integrations and protected-workload continuity remain pending.

## APX-LIB-004 · Personalized launch profiles and session orchestration

Original LIB-004 snapshot based on 8822017. Named profiles, preview, one-time native authorization, process-confirmed telemetry, overlay and resource leases, supervised Studio capture and recovery indicators. [Scope, evidence and Windows procedure](apx-game-library-launch-profiles.md). Linux regression passed 439/440 with no skips, including all 17 additions. The original Rig archive is missing. The adaptive clock fixture passed 12 repeated runs. Desktop and handler checks, both builds and simulated Electron interactions passed. See LIB-004A for current status.

## APX-LIB-004A · Workspace reconciliation and recovery

Local WIP on codex/lib004. Verified all 28 files against 8822017 and preserved the original work at 2b19a33. Added native scoped approvals, revocation, emergency disable, overlay deferral and summaries, and Rig session and restoration visibility. Linux passed 452/453 with zero skips. The missing physical archive accounts for the single failed baseline case. All 30 additions passed. The isolated adaptive test file passed 20 repeated runs plus the delayed check. Both type-checks, builds, database fixtures and updated headless UI passed. [Recovery, evidence and Windows handoff](apx-game-library-launch-profiles-recovery.md). Pending SSD reconciliation, authentic measurement evidence, clean regression and 12 supervised Windows cases. No release or LIB-005 work.
