# RIG-SL-001 · Stability Lab implementation and validation

13 December 2026 · Recovered SSD workspace · Development only

## Execution boundaries

Open My Rig → Stability Lab. Begin with Quick idle monitoring, then consider the small memory check and recovery monitoring. Check conditions, choose Start test and confirm the desktop prompt for each run. No automatic starts, resumptions, setting writes or profile certifications. Emergency stop cancels APX work only. Renderer loss, navigation and system suspend interrupt the run. The main process supervises even when the view is hidden. A frozen main process cannot issue more work permits.

| Mode | Implementation and limits |
| --- | --- |
| Idle and recovery | Passive observation of shared telemetry, without a generated load. Recovery records the selected interval and cannot establish return to a pre-load baseline by itself. |
| Memory integrity | One isolated [Node worker](https://nodejs.org/api/worker_threads.html) with 1, 2 or 4 MiB explicitly bounded typed array. One 128 KiB slice per permit, separate write and verify passes cycling AAAAAAAA, 55555555, index and inverted index. Heap limits alone would leave external allocations uncovered. This samples application memory only. Use separate boot-time diagnostics for broader coverage. |
| CPU | Development harness only. One or two workers sum integers 1 through 1024 and check 524800 in 1–3 ms slices. No approved physical provider with package power, temperature, throttling and model-specific limits. |
| GPU | Locked. [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) is a candidate. Device selection, independent cancellation, reset recovery, output checks and model limits require validation. No artifact detector. |
| Combined | Definition and joint prerequisite checks only. Both component gates fail closed. No coordinated physical execution until individual cancellation and recovery are verified. |

Workload code is first-party. No third-party stress executables, drivers, injected code or external workload licenses were added. CPU calculations can be optimized by the runtime and have no calibrated stress intensity.

## Supervision and evidence

Quick, Standard and Extended observe 15, 60 and 180 seconds with warmup/cooldown of 3/5, 5/10 and 10/20 seconds. Custom allows 10–300 seconds, 2–30 seconds warmup and 3–60 seconds cooldown. The desktop validates the definition, refreshes inventory and checks the hardware, drivers, plan policy digest, AC source and optional compatible profile before and after consent. A configuration change at completion makes the result inconclusive. Intermediate changes that revert between checks may escape detection. Profile matching refers to the last preflight only.

APX resource budgets reserve at least 2 GiB or 20% of RAM, whichever is greater, beyond the allocation. Memory checks require commit below 80% and zero reported page reads. Ordinary disk-backed reads can block testing. These policies cannot guarantee zero paging. CPU and RAM samples and required Windows counters expire after four seconds. Reported GPU throttling, exhausted thermal margin or a reported device temperature limit stop work. No universal temperature or voltage limit is assumed. Missing optional readings remain unknown. CPU package sensors and GPU hotspot are unavailable here.

A 100 ms desktop timer checks the monotonic deadline, worker and journal. Sensor and workload conflicts are checked roughly twice a second. One outstanding permit per worker, 1.5 second heartbeat and worker lifetime timer bound execution. Voice, recording, replay, gameplay and competing transactions take priority. No changes to security or thermal protections.

[Get-WinEvent](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.diagnostics/get-winevent) reads local System and Application windows approximately every six seconds and at finish. Queries overlap by two seconds and fail closed above 512 entries per log. [WHEA](https://learn.microsoft.com/en-us/windows-hardware/drivers/whea/whea-hardware-error-events) IDs 17/19/47 and 18/20/46 use locally inspected corrected and fatal provider metadata respectively. Other severities remain unknown. Display 4101 indicates possible [driver recovery](https://learn.microsoft.com/en-us/windows-hardware/drivers/display/timeout-detection-and-recovery), Application Error 1000 a crash, [Kernel-Power 41](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/event-id-41-restart) and EventLog 6008 unexpected shutdown indicators. Events can be unrelated, delayed or logged only on the next boot. Missing permissions, log gaps and truncated visibility prevent a clean conclusion. No post-reboot causal attribution. Worker mismatches are direct calculation failures.

Local rig-stability-v1.json retains 10, 20 or 50 records with periodic checkpoints. Recovery marks unfinished entries Interrupted through their last checkpoint. Up to 100 Windows events per run plus safety reasons. Sanitized exports omit profiles, fingerprints, hardware names, process details and raw event messages. Times and numeric readings remain. Receipts have separate retention. Gaming history counts provide context only. No Stability data trains Optimization Memory or unlocks tuning.

Completion requires at least 90% of elapsed one-second bins with valid required samples, full time, no reported incidents or limitations and at least one verified pattern pass for memory. Coverage does not quantify optional sensor availability. A clean interval cannot prove absolute stability.

## Physical Windows validation still required

With explicit approval per run, verify inventory, power and sensor freshness on the target PC. Compare passive readings with Windows counters, verify cancellation during each phase, inspect private bytes and paging before and after each memory size, check protected workload precedence, confirm cooldown, restart recovery and independent event timestamps. Use simulated faults for unsafe conditions. Validate model-specific sensors, worker shutdown and recovery separately before considering any CPU, GPU or combined physical load. No high-load test, hardware tuning, AutoTune, publication or release was performed.

## Development validation

Windows 11 Pro build 26200, Ryzen 7 5800X, 32 GiB, RTX 5060. Read-only 30-second Windows event query returned zero matching incidents. No physical Lab session initiated.

- node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs passed 287 of 287, zero skipped or cancelled. Eight Stability tests cover bounded development permits, memory pattern readback, worker exit and timeout, simulated permissions, protected workloads, freshness, events, cancellation, fingerprints, deadlines, recovery, deletion and persistence.
- npm run desktop:check, npm run build and node scripts/build-electron.mjs passed. LiveKit 583.51 kB chunk warning remains.
- node scripts/rig-lab-navigation.mjs initially exceeded its 22-second window. With 50 seconds allowed, Simple and Advanced navigation, disabled Start before preflight and receipt export/deletion passed. This smoke check never confirms a physical run.
- git diff --check passed with core.safecrlf disabled for the check.
