# My Rig V1 production readiness · RIG-PROD-001

14 December 2026 · **Hold public beta**. Automated gates passed in the recovered Windows checkout. No release, tuning, stress test or AutoTune work. No gameplay benefit established.

## Launch blockers

1. Obtain physical evidence for repeated comparable game runs, total overhead and uninterrupted protected workloads. Include a closed baseline, collector cost, native processes, minimized operation, active voice, recording, replay, finalization and notification delivery.
2. With explicit approval on a disposable profile, record original, applied and restored state for a supported reversible action. Exercise game crash, app kill, restart, sleep and resume during capture and recovery. Verify stale ownership and external edits prevent overwrites. Retain failed runs.
3. Validate hotplug, display changes, multi-adapter machines and missing providers on the packaged Windows build. Verify trusted binaries and shortcut registration in a single-instance install. The isolated restart log includes an incomplete overlay shortcut stack fragment. Cause unresolved.
4. Finish direct interaction coverage for privileged actions, dialogs, error recovery and assistive technology. The route census cannot certify each control or all combinations of settings.

## Feature assessment

Status applies to the indicated surface only. More restrictive rows take precedence for execution.

|Surface in Simple or Advanced|Status|Evidence and limits|
|---|---|---|
|Overview navigation, mode persistence, dashboard sizing, walkthrough|Production-ready|Isolated restart, skip and revisit, card resize and settings focus checks|
|Games and discovery, performance targets|Beta|Registered game and objective flows depend on correct executable and display detection|
|Performance, Processes, Resource Monitor, Frame Guard|Beta|Graph controls and telemetry lifecycle checked. Gameplay attribution needs live captures|
|Performance Receipts|Beta|Local view, export and deletion exercised with isolated data|
|Optimize, Configuration, Startup apps, Optimization Center|Restricted|Only existing approved actions within authorization and recovery rules|
|Game Boost, Optimization Lab, competitive benchmarking|Pending physical validation|Synthetic comparison and recovery tests cannot prove net benefit or reliable physical restoration|
|Adaptive Performance|Experimental|Decision logic and safe mode controls tested. No efficacy claim|
|Optimization Memory|Beta|Historical evidence must remain comparable and current|
|My hardware, Hardware, Thermals, Displays, Storage inventory|Beta|One NVIDIA host checked. Readings vary by provider|
|Driver Intelligence|Beta|Inventory available. Vendor coverage varies. No automatic installation|
|Hardware Tuning, Stability Lab preflight|Restricted|Read-only capability and sensor inspection. Keep lockouts|
|Diagnostics, Capabilities, System audit|Beta|Inventory and diagnostic visibility depend on platform and access|
|Protected workload continuity, long-run resource management and recovery|Pending physical validation|Automated guards only|
|Physical stress testing, clock and voltage writes, unsupported sensor substitution|Unsupported|Remain disabled. Missing data stays unavailable|

## Findings and changes

- On the Ryzen 7 5800X, RTX 5060, 32 GB Windows machine, Win32_VideoController returned 4,293,918,720 bytes. [AdapterRAM is uint32](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-videocontroller). NVIDIA reported 8,151 MiB. Hardware details and adapter summaries now use a unique NVIDIA match with fresh capacity within five seconds. The audit saw unavailable during initialization and then 8.0 GiB dedicated VRAM. Ambiguous, missing, failed or stale readings stay unavailable. No substitution of shared memory. A disconnected selected GPU no longer silently switches devices.
- The sensor check lacked CPU package temperature and power, effective clocks, thermal throttling, package power limit and GPU thermal limit. GPU temperature, power and clocks were reported. Availability alone does not validate calibration.
- Shared overlapping startup reads, guarded stale responses and allowed a 250 ms handoff between owners. Removed idle Lab interval reads, retained active refresh and focus recovery. Fixed repeated run focus, stale resource errors, dashboard layout hiding Performance graphs, invalid mode transitions and edge reorder controls. Settings handles initial focus, Tab, Escape and return focus. Existing styling and reduced-motion behavior retained.
- Suspend now interrupts affected tests and benchmarks. Resume reuses inventory refresh. Automated cases cover stale and failed providers, interrupted benchmarks, transaction recovery and restoration conflicts, protected resources and damaged local state. Actual OS power transitions, unexpected process kills, game crashes and unplugging remain open.
- Studio IPC review counted 80 handlers with 74 direct renderer checks and six export checks through the common owner and export guard. Main frame, sender and trusted URL checks, context isolation, sandbox and disabled renderer Node integration remain in place. PresentMon uses an Intel Authenticode check and separate arguments. Reviewed picker restrictions, vendor allowlist, authorization and restoration paths. Tightened vendor key checks and validated artwork path, regular file, identity, size and header before accepting bounded image data. Header checks cannot guarantee decoder safety. Receipt and diagnostic exports use selected fields. Treat raw competitive reports as private since they can contain machine details. No independent security certification or comprehensive native dependency verification.

## Walkthrough and evidence

My Rig offers eight short steps covering detection, modes, discovery, targets, Boost, Lab, Adaptive Performance and compatibility. Skip or reopen without applying settings. Expand Physical validation checklist and select gameplay, overhead, restoration, protected workloads, hardware or device lifecycle. All start pending. Attach a reviewed local file up to 4 MiB, add a specific observation, attest to testing and record failure or operator pass. For gameplay and overhead use matching repeated APX competition JSON with at least three blocks. Other items accept observation logs. Keep originals separately. The local record stores a digest, note, date and operator decision. Checks reject known fixture markers and invalid comparisons but cannot authenticate a human account. Results grant no permissions. No physical item was marked passed.

## Reproduction and measured scope

Run in the recovered checkout with dependencies installed.

```powershell
node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs
npm run desktop:check
npm run build
node scripts/build-electron.mjs
$env:APX_RIG_AUDIT='1'
node scripts/rig-lab-navigation.mjs
```

312 passed, zero failures, cancellations or skips. Desktop check, frontend production build, Electron bundle, navigation and diff whitespace checks passed. Vite warned about the 583.51 kB LiveKit chunk.

The isolated Electron audit traversed all 13 Simple and 23 Advanced routes. Across 624 mounted control appearances including repeats, the naming heuristic, alert scan and horizontal overflow checks flagged zero problems at the tested size. Direct exercises included graph pause, resume, expansion and history reset, Lab duration, Adaptive mode controls, receipts, driver inventory, Stability preflight, tuning locks, walkthrough, settings, layout and same-profile restart. Rig owners returned to zero after unmount. No exhaustive mutation, full screen reader, reduced-motion or viewport matrix was performed.

Local audit log at build/rig-validation/navigation-p8GvaX/profile/audit.jsonl. Used the longest contiguous equal process-count segment with monotone cumulative CPU and gaps under 1.8 seconds. 56 samples over 55.338 seconds, four Electron-reported processes. Summed [CPU time](https://www.electronjs.org/docs/latest/api/structures/cpu-usage) advanced 5.524 seconds, about 0.624% of 16 logical CPUs. [Memory](https://www.electronjs.org/docs/latest/api/structures/memory-info) in MiB, minimum / mean / maximum, was 525.4 / 586.8 / 623.4 working set and 266.2 / 418.8 / 641.5 private bytes. Shared pages can count twice. Hidden automated navigation ran without normal background throttling. These figures include the harness and exclude unreported workers. No GPU cost, isolated Rig delta, steady-state leak rate or improvement can be inferred.

## Follow-up improvements

Instrument per-route IPC and render counts, run long-duration heap and GPU traces, broaden keyboard and viewport automation and evaluate lazy loading of LiveKit without interrupting active calls.
