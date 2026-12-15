# RIG-SL-002 · Sensor compatibility and physical validation

14 December 2026 · Recovered SSD worktree · Development build

## Findings on this PC

Read-only Windows inventory identified an AMD Ryzen 7 5800X and NVIDIA GeForce RTX 5060, Windows driver 32.0.16.2147. The system NVIDIA SMI executable was present. An isolated Electron profile opened the actual Stability Lab in Advanced mode and requested Check conditions. No start or consent command was issued. The following is the observed preflight snapshot. A reported value establishes availability at that instant only. Independent reference verification is pending for every hardware reading.

| Source | Reported | Unavailable or limited |
| --- | --- | --- |
| OS and Windows counters | CPU utilization, available RAM, commit, page reads and reported processor frequency | Utilization is smoothed. Clock counters do not establish effective frequency. |
| AMD package | No direct readings | Package temperature, package power, effective clocks, thermal throttling and package power limit |
| NVIDIA SMI | GPU temperature, power, thermal margin, power limit, graphics clock and thermal and power throttle flags | Absolute GPU thermal limit missing. Margin does not supply an absolute ceiling. No artifact detector. |

The [AMD 5800X product page](https://www.amd.com/en/products/processors/desktops/ryzen/5000-series/amd-ryzen-7-5800x.html) specifies 90 °C Tjmax. APX displays it for the exact 5800X only as a specification. It does not apply it to the 5800X3D, infer package power from TDP or authorize a workload. No CPU temperature was inferred from motherboard or ACPI zones.

## Provider review

- [AMD Ryzen Master Monitoring SDK](https://www.amd.com/en/developer/ryzen-master-monitoring-sdk.html) is the preferred Windows evaluation candidate for Ryzen. Review the [SDK agreement](https://www.amd.com/content/dam/amd/en/documents/developer/additional-eulas/ryzen-master-monitoring-sdk-eula.pdf), deployment rights and specific binary version before bundling. Confirm exact processor support, official signed driver installation, required privileges, package versus per-core semantics and power domain. No SDK or vendor driver was installed or redistributed. No matching Ryzen Master service was found in the local service-name check. That check cannot establish that every possible vendor interface is absent.
- Intel [PCM license](https://github.com/intel/pcm/blob/master/LICENSE) uses BSD-3-Clause with attribution and notice obligations. Its [Windows instructions](https://github.com/intel/pcm/blob/master/doc/WINDOWS_HOWTO.md) describe privileged driver setup. No approved signed deployment or validated Intel processor was available. APX will not load test drivers or change Windows signing policy. No compatibility assumption transfers to AMD.
- [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) uses [MPL 2.0](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/blob/master/LICENSE). Redistribution requires review of covered source, notices, component licenses and any privileged driver dependencies. Some sensors require administrator rights. The local WMI namespace check did not find a LibreHardwareMonitor provider. No library, low-level access or elevation was added.
- Existing [NVIDIA SMI](https://docs.nvidia.com/deploy/nvidia-smi/index.html) collection uses the installed driver tool. Fields depend on adapter and driver support. The Lab uses adapter index zero and that adapter's observation time. Physical compute requires an exact validated mapping from compute device to monitored device. Matching vendor alone is insufficient.
- The isolated development GPU worker uses first-party WGSL and the [WebGPU standard](https://www.w3.org/TR/webgpu/). It needs WebGPU availability and a compatible non-fallback adapter. No redistributable vendor workload was added. The worker is deliberately outside the production launch path.

## Workflow and safeguards

Open My Rig → Stability Lab. Select baseline and Check conditions. Expand Sensor compatibility. The snapshot shows identity, units, source, source time, observed interval where available, direct or derived origin, limitations and eligibility. Missing intervals stay unknown. Safety-critical samples expire after four seconds. Windows System and Application log read access, known AC power, an intact journal, compatible hardware configuration and no conflicting workload are required. Live start repeats preflight around a native confirmation. Selectors alone cannot launch work.

The desktop enforces the following APX workflow budgets. These are not vendor operating limits.

1. Confirm the intended device and review missing sensors and permissions. Stop if required inputs are unavailable.
2. Separately approve idle monitoring. A successful baseline must match the hardware, driver, plan, power source and profile fingerprint within 30 minutes. Any intervening unsuccessful run for the configuration requires a fresh baseline. Simulated and legacy runs cannot grant readiness.
3. Select short check and explicitly approve the 1 MiB application memory check. Keep the computer idle through warmup, observation and cooldown. Missing cooldown evidence prevents a clean result. Review events, patterns, coverage and any limitations before proceeding.
4. Optional larger or longer checks require that short check after the matching baseline. Select recovery for additional passive observation. Each launch needs its own confirmation. This validation samples a small application allocation only. It cannot certify physical RAM.

Shared telemetry, Hardware Tuning profile compatibility, Resource Intelligence workload locks, the desktop timer and Windows event reader remain in use. Local records include the preflight snapshot and evidence origin. Receipts include source and reported sensor count. Portable exports omit the hardware report. No extra polling or permanent worker was added. No tuning or AutoTune access follows from any result.

| Mode | Current readiness |
| --- | --- |
| Idle and recovery | Passive, subject to live gates and approval |
| Memory | Gated 1–4 MiB worker. OS responsiveness and live allocation return still need physical observation. |
| CPU | Development controls only. One or two bounded calculation workers with heartbeat, deadline, cancellation and a supervised cooldown contract. No approved package provider. |
| GPU | Development worker only. One outstanding dispatch, 64–256 words, at least 100 ms between permits, 1.5 s watchdog, at most 150 permits and a 15 s device timer. Host readback checks all words. Physical cancellation of in-flight GPU commands and driver recovery remain unverified. |
| Combined | Locked. Neither individual workload has physical safety clearance. |

## Automated validation

- Full Node regression suite passed 297/297 with zero failures, cancellations or skips. The 18 Stability tests include a short CPU development permit, application buffer readback, deliberate pattern corruption, worker exit and heartbeat, cancellation, telemetry expiry, log permission failure, fingerprint and baseline gates, deadline, cooldown, privacy and restart recovery.
- A simulated GPU device exercised buffer cleanup, dispatch size and corrupted output. A dedicated worker with a mock adapter exercised cancellation during adapter acquisition. No physical adapter was requested by these fixtures. WGSL compilation on a real device remains unverified.
- Desktop type-check, frontend production build and Electron bundle passed. Vite warned about the existing 583.51 kB LiveKit chunk. Git whitespace check passed.
- Electron navigation passed Simple and Advanced mode selection, the guided presets, disabled Start before preflight, the actual read-only compatibility snapshot and receipt exports/deletion. The initial disclosure check read page text during expansion. The corrected check verifies the opened report and its contents directly.

## Separately authorized Windows validation remaining

No physical Lab run, independent reference measurement or high-load stress test was performed. Before enabling a CPU or GPU path, validate a signed supported provider and documented per-model operating envelope, bind exact hardware identifiers, and verify sample cadence, gaps and units against an approved reference at matching timestamps. Record reference utility/version, privilege level, machine fingerprint, raw readings, discrepancies and manufacturer accuracy criteria. Do not mark a sensor verified without that evidence.

After explicit approval for each supported step, capture idle baseline, short individual run, emergency stop, allocation cleanup, OS responsiveness, cooldown and event logs. Record elapsed time, peak memory, paging and post-exit worker counts. Simulate missing readings, faults and conflicting activities. Do not induce real driver resets or hardware faults. Review evidence before considering another run. Combined execution, hardware tuning and AutoTune remain disabled. No performance or stability improvement is claimed.
