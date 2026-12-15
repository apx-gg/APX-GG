# ADV-008 · Resource efficiency validation

13 December 2026 · recovered SSD workspace · local Windows controls only

## Conditions and boundaries

Windows 11 Pro build 26200, Ryzen 7 5800X, 16 logical processors, 33,432,260 KiB visible RAM, RTX 5060, 1920 × 1080 at 240 Hz, AC. Electron production bundles in isolated user-data folders on the same running host, default resource preferences, no signed-in account or real game. No attempt to control unrelated host activity, flush OS caches, acquire another application's shortcuts or tune Windows. These are short engineering observations. A different process mix or asset cache can dominate them.

## Audit and decisions

| Surface | Observed boundary and action |
|---|---|
| Main, APX Core and startup | Startup previously fetched the full Rig inventory for profile preferences and Lab revalidation. Read preferences directly. Skip the empty Lab inventory only after loading history and reconciling pending restoration. Keep full validation for existing evidence. Lock each Electron user-data profile before constructing services. |
| Renderer, GPU and native workers | Route and window policy come from desktop IPC. Clear renderer leases on navigation, crash and close. One Windows collector and one optional NVIDIA process per shared telemetry service. Drop late output from previous workers. GPU process CPU and private memory belong to tree totals. Its presence cannot measure APX GPU utilization. |
| Authentication, presence and essential notifications | Preserve session restoration, heartbeat, subscriptions, notification polling and realtime events. Gate only optional people and nickname refresh. Protected entries express reservation, not proof of a signed-in session. |
| Social and messaging | Multiple consumers of the five-second social overview could overlap. Coalesce in-flight reads by user and evict on completion. Gate optional message list reloads. Preserve unread and live conversation updates. |
| Voice and shared screen | LiveKit was pulled into the lazy controls as soon as a conversation opened. Import it on join and invalidate pending imports on unmount. Room actions, screen capture and gain processing remain independent of resource preferences. No active-call test account was used. |
| Teams and Communities | Existing route boundaries retained. No independent polling loop found in the page components. Community timeouts and server subscription behavior require signed-in tracing. |
| Intel | No separately attributable desktop worker identified. No cost assigned. |
| My Rig, Game Boost, Lab, Frame Guard | Previously Lab and gameplay shared one boolean. Independent owners for Rig UI, observer, gameplay and Lab. Avoid full history cloning for a last sample or short window. Skip hidden rendering and redundant monitoring renewals. Lab and gameplay keep their native measurement cadence. |
| Studio Capture, replay and audio | Existing independent capture continues. Replace the global compatibility recording status timer with Studio events. Suppress hidden meter reads and pause off-tab compatibility preview playback. Never select an encoder, reduce capture quality or stop a media stream for resource policy. |
| Studio Editor | Load editor separately from Studio. Gate thumbnail, waveform and filmstrip jobs, stop hidden playback, detach inactive media sources and retain the project. Existing effect cleanup releases generated URLs and cancels pending artwork. Preserve explicit export finalization and its owned temporary-file cleanup. Optional deferral refuses new editor exports during gameplay and asks for retry, with no automatic queue or deletion of project media. |
| Overlay, shortcuts and discovery | Keep managed shortcuts, rollback and rebinding in Settings → Keybinds. A failed registration can also mean an OS reservation or another product. Concurrent deep scans are rejected. Pause deep traversal when hidden, playing or recording. Cancel renderer-owned scans on teardown. Explicit quick scans remain user initiated. |
| Background services | Update checks, restoration and recovery remain independent. Settings saves use recoverable JSON on explicit change. No extra telemetry process for profile selection. The coordinator checks state every three seconds and on demand. CPU and GPU pressure depend on existing fresh telemetry. |
| Bundles | Rig and Studio were already lazy. SVG graphs use local rendering. No new chart or media library was added. No duplicate LiveKit runtime was needed. The remaining large chunk is the SDK itself. Threshold unchanged. |

## Policy and retention

Automatic selection uses a five-second dwell and fifteen-second cooldown. Game sessions take precedence over battery and pressure. CPU 85%, memory 90% or GPU 95% can enter pressure. Recovery requires less than 70%, 80% and 80% respectively on available readings. A manual preference applies immediately. Full Experience and Balanced permit foreground optional work. Gaming Priority, Low Resource and Battery Saver share conservative deferral behavior. The resource monitor uses 1, 2 or 5 second polling with one outstanding request and pauses when hidden. The tree source normally samples at least five seconds apart. Views cover 15, 60 or 120 seconds and deduplicate tree readings. Lifecycle records are bounded to 64 transitions, resource history to 900 samples and monitor transport to 125 samples. A route state describes service policy, not measured process attribution or proof of module eviction.

## Windows measurement protocol

1. Build the baseline and run `node scripts/resource-control.mjs before` before applying efficiency changes. Repeat with `after` for the final build. Each creates a fresh isolated desktop and then reuses its profile once. Fresh is a profile-cold start, not a reboot. Start timing immediately before process launch and stop at main window show. The sign-in screen is visible for 10 samples, minimized for 10, restored for ten two-sample cycles, then observed for 12 settling samples. Nominal spacing is one second. Navigation times measure the production Rig dynamic import, telemetry subscription and first real snapshot IPC, not authenticated screen paint. Release monitoring after every cycle.
2. Use `node scripts/resource-tree-control.mjs <before-folder> <after-folder>` with the two resource-control output folders. The temporary harness hides the main window and calls the shared gameplay sampler 36 times, about 1.01 seconds apart. The candidate receives a synthetic game-active signal. No optimization, game, PresentMon or external process is manipulated. The second-launch experiment in [separate data](rig-resource-instance.json) used the intermediate candidate and TEST_DUPLICATE=1. It is excluded from the paired comparison because it changed focus and process count.
3. Run `node scripts/resource-soak.mjs` for the isolated monitor, overlapping leases, mock compatibility buffering signal and settings reload. Run `node scripts/resource-summary.mjs` to regenerate the tables.
4. Foreground table cells show CPU mean / peak %, then private memory mean / peak MiB. Sum Electron app metrics once per process per sample, using reported CPU percentages without a second core normalization. This includes the browser, renderers, GPU and Electron utility processes. External native collectors are missing from these figures. The measurements include instrumentation overhead. Do not add the two tables.
5. Tree CPU uses the sum of cumulative kernel and user CPU deltas divided by elapsed seconds and 16 logical processors, multiplied by 100. Missing processes, changed identities and first samples have no valid delta. Sum private bytes for distinct descendants including the samplers. Shared pages are excluded. Short-lived processes between observations may be missed. No reliable per-module GPU, disk or network attribution is available.

Raw data covers [baseline](rig-resource-before.json), [intermediate](rig-resource-intermediate.json), [candidate](rig-resource-after.json), [monitoring](rig-resource-tree.json) and [repeated ownership](rig-resource-soak.json).

## Measurements

| Bundle | Profile | Show ms | First Rig ms | Repeat Rig mean ms | Visible | Minimized | Rig cycles | Settling |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| before | fresh | 1553 | 94 | 15.44 | 2.57 / 4.70% · 291.19 / 321.50 | 0.08 / 0.14% · 261.26 / 261.62 | 4.05 / 9.38% · 363.55 / 578.27 | 3.45 / 4.93% · 557.67 / 625.83 |
| before | warm | 1201 | 42 | 8.56 | 1.21 / 5.18% · 500.42 / 562.80 | 0.03 / 0.05% · 415.49 / 417.42 | 0.31 / 3.69% · 413.41 / 476.04 | 0.02 / 0.06% · 318.53 / 318.81 |
| after | fresh | 486 | 319 | 8.89 | 2.39 / 4.36% · 279.21 / 289.83 | 0.01 / 0.03% · 260.13 / 260.18 | 0.94 / 2.20% · 299.51 / 334.27 | 2.12 / 2.38% · 263.61 / 263.69 |
| after | warm | 376 | 278 | 8.44 | 1.60 / 2.18% · 270.75 / 281.68 | 0.02 / 0.06% · 255.51 / 255.59 | 1.00 / 2.20% · 303.34 / 339.18 | 2.09 / 2.11% · 262.74 / 262.82 |

| Bundle | Tree CPU mean / peak % | Valid deltas | Private mean / peak MiB | Process counts | Collector references cleared |
| --- | --- | --- | --- | --- | --- |
| before | 0.48 / 0.50 | 6 | 350.07 / 370.89 | 8 | true |
| after | 0.48 / 0.54 | 6 | 345.60 / 364.78 | 8 | true |

Observer exercised for 121.23 seconds across 60 cycles. 22 distinct tree observations. CPU mean / peak 0.47 / 0.57%. Private MiB mean / peak 345.32 / 366.10. First / last five private MiB means 342.61 / 353.91.
The first-to-last five-sample private mean rose by 11.30 MiB. This warrants longer testing. The 60 ownership cycles exercised real desktop IPC with synthetic module and compatibility state. Observer cleanup and the saved Battery Saver override survived the test and isolated restart.


### Interpretation

- Window show time was lower in these two launches. Initial Rig module and snapshot time increased to 319 and 278 ms from 94 and 42 ms. Deferring hardware discovery moved work to first use. The nine remaining cycles averaged 8.89 and 8.44 ms versus 15.44 and 8.56 ms.
- The warm visible CPU mean rose from 1.21% to 1.60%. Warm Rig-cycle and settling CPU also rose, with settling at 2.09% versus 0.02%. The fresh baseline and warm baseline varied substantially in CPU, private memory and process count. These samples do not establish a general idle or navigation saving. Repeat alternating builds and collect renderer traces before assigning a cause.
- The hidden synthetic control sampled eight processes in each build. The average tree CPU was 0.48% in both, with six valid deltas each. Mean private bytes fell by 4.47 MiB and peak CPU rose by 0.04 percentage points after rounding. Both differences are inconclusive. The candidate transitioned from Balanced to Gaming Priority. Both cleared collector references after release. This checks APX ownership, not the absence of every possible orphan after a crash.
- The secondary process using the same user-data directory exited with code 0. A distinct data folder still permits isolated testing. Such instances can still conflict over system-wide bindings. Settings → Keybinds supports replacing the replay binding. Another application owning a shortcut is not identified or stopped.

### Production bundle observations

| Chunk | Baseline kB | Candidate kB | Loading boundary |
|---|---:|---:|---|
| App | 429.75 | 430.88 | Initial application |
| RigPage | 258.05 | 259.02 | My Rig |
| StudioPage | 250.90 | 133.79 | Studio |
| StudioVideoEditor | included | 119.65 | First editor opening |
| DirectVoiceControl | 578.23 | 33.57 | Conversation controls |
| LiveKit | included | 583.51 | Join voice |

Sizes are minified Vite outputs. Separate SDK import changes chunk composition and does not imply a smaller total download. LiveKit still exceeds 500 kB. Check voice join delay on a cold authenticated desktop. Existing Room cleanup and route retention still need a real call. No package was added.

## Provisional budgets

These are engineering review triggers on this host, not achieved service levels. The first three use the short Electron-only control. The remaining thresholds are planning targets for full-tree validation, including native work. CPU is machine-normalized percent over matched windows. Memory is mean private MiB. Encoder choice, content, game and media resolution must be held fixed when comparing.

| Workload | Review trigger | Evidence required |
|---|---|---|
| Window show | 1,600 ms fresh or 1,250 ms warm | At least ten alternating launches per build and signed-in readiness |
| Visible idle | 3% CPU or 550 MiB | Ten minutes after sync |
| Minimized idle | 0.25% CPU or 450 MiB | Ten minutes with active notification delivery |
| Rig monitoring | 1% CPU or 450 MiB | Real game and validated PresentMon data |
| Game Boost | 1.5% CPU or 500 MiB | Same scene, authorized action and verified restoration |
| Voice | 3% CPU or 650 MiB | Two participants and reconnect test |
| Recording | 8% CPU or 1,024 MiB | Fixed 1080p60 hardware encoder, frame and audio integrity |
| Replay | 6% CPU or 1,024 MiB | Fixed buffer length, save and verify clip |
| Editor | 15% CPU or 1,536 MiB | Fixed project preview, seek and reopen |
| Combined | 20% CPU or 2,048 MiB | Voice, replay, game and Rig with scripted notification |

### Outstanding validation and limitations

1. Run cold-boot and authenticated ABBA trials on Windows, including a battery-powered system and integrated graphics. Capture foreground focus and background task traces. Repeat frame capture with APX closed, idle, monitoring, authorized Boost and minimized. This work does not establish gaming gains.
2. Verify real voice, screen sharing, notification delivery, audio capture, recording finalization, replay saves, combined workloads and profile changes. No private calls, recording, game launch or hardware change were performed here. Validate the restart-only acceleration preference on supported systems.
3. Run at least two hours of idle and navigation testing. Include repeated real editor projects, benchmark recovery, cancelled discovery, active media, app restart and renderer crashes. Compare process-private plateaus, handle counts, child lifetimes, object URLs and listener counts. A bounded short test cannot exclude long-term leaks.
4. Profile native collector overhead and the remaining SDK chunk. Obtain separate GPU, disk and network counters with trustworthy process identity before setting budgets for those resources. The monitor explicitly labels shared system counters. No result here assigns those counters to APX, a module, or a specific game.

## Automated checks

270 tests passed with zero failures, cancellations and skips. Desktop type-check, frontend production build, Electron bundle, isolated navigation including the Resource Monitor in Simple and Advanced, receipt export, deletion and Git whitespace checks passed. Navigation temporarily simulates a visible document for the hidden observer. The LiveKit warning remains. No release or publishing was performed.
