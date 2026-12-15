# APX Rig performance validation · 12 December 2026

**Gaming result remains inconclusive.** Six short Direct3D control runs measured background overhead. No game was running, no game settings or replay were supplied, and a manual plan change was not approved. Neither Game Boost arm was measured. There is no evidence here of a gaming improvement or regression relative to Windows, APX closed, or Razer Cortex.

## Machine and scope

- Recovered SSD worktree at 050053d with existing local edits. APX desktop 0.3.1, Electron 45.5.0, Windows 11 Pro build 26200, Ryzen 7 5800X (8 cores, 16 logical processors), 34,234,634,240 bytes OS-visible RAM, RTX 5060, driver 621.47. Windows reported 1920 × 1080 at 240 Hz. AC power.
- No game, preset, graphics options, frame limit or live competitive session tested. Control was a hidden 320 × 240 hardware D3D11 flip-discard swap chain, sync interval zero, 7 ms requested sleep and one intentional 400 ms pause. Windows scheduling dominated this lightly loaded workload. No display FPS is inferred.
- Intel-signed PresentMon 2.3.1 x64, unprivileged, separate ETW session and explicit target PID. The [console interface](https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md) was used with v1 metrics. It warned of reduced coverage for short-lived and other-account processes. No elevation or game hooks.
- [Reproduction instructions and five-mode design](protocol.md) · [per-run and aggregate data](aggregate.json) · [power audit](power-audit.json).

## Measurement findings

The original case-sensitive parser discarded every actual interval because the installed provider emits `msBetweenPresents`. APX now matches headers case-insensitively. One independent check used QueryPerformanceCounter immediately before every Present call. Of 1,350 successful calls, 1,349 consecutive intervals were expected. Application-present rates include dropped presents. These numbers describe the calibration probe only.

| Capture | PID | Count | Reference / APX average FPS | 1% low | 0.1% low | P50 / P95 / P99 ms | >50 ms events |
|---|---:|---:|---:|---:|---:|---|---:|
| [Direct CSV](control-present.csv) vs [QPC](control-qpc.csv) | 29888 | 1349 | 63.678424 / 63.678447 | 22.871 | 4.782 | 15.410 / 15.759 / 16.097 | 1 |
| [Live adapter](live.json) vs [QPC](live-qpc.csv) | 29036 | 1349 | 63.622377 / 63.622407 | 22.407 | 4.638 | 15.415 / 15.768 / 16.068 | 1 |
| [Exit drain](drain.json) vs [QPC](drain-qpc.csv) | 26544 | 1349 | 63.605742 / 63.605769 | 22.879 | 4.780 | 15.420 / 15.840 / 16.085 | 1 |

The direct capture covered 21.1845619 s versus 21.1845694 s independently. The live adapter found the intentional stall at interval 1,100. Raw live polls show no frames for the first four seconds including the 3.5-second initialization wait. ETW delivered batches. In the exit run 1,332 intervals were available when the process ended and 17 arrived during shutdown. The adapter now keeps stdout open for a bounded drain and saves the final summary. Historical JSON contains the last computed recent rate at shutdown. The final UI code clears that value after exit.

The two background sessions recorded the correct PID and completed without actions ([25116](run-2-monitor/session.json), [30724](run-3-monitor/session.json)). Real menus, loading, swap-chain recreation, focus transitions and game exits remain unverified. The live dashboard includes menus and loading if they present on the same chain. The benchmark rejects detected focus loss and exits and requires manual scene review. It cannot infer scene identity or detect every short alt-tab.

## Overhead experiment

Two blocks used opposite order, first closed → inactive → monitor, then monitor → inactive → closed. APX ran with isolated signed-out settings, splash skipped and its renderer hidden. The monitor arm used a balanced profile with proposals disabled. No internal frame provider ran during these six captures. The independent collector ran in every arm. No recording, replay or voice workload was introduced.

The full 16-second captures were retained. One included the planned pause at 15.9355 seconds while others missed it. After inspecting this mismatch, analysis used the first 1,000 intervals of **every** capture and screened for the deliberate pause. The common segment lasted about 15.4 seconds. This post-hoc comparison is exploratory. Lows use the reciprocal mean of the slowest 10 and 1 intervals respectively. Percentiles use nearest ranks. Counts above 50 ms were zero in each common segment, or zero per minute over this brief window.

| Block and raw run | PID | Avg | 1% | 0.1% | P50 / P95 / P99 ms | Dropped | APX CPU % | APX MiB |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| 2 [closed](run-2-closed/) | 22548 | 64.832 | 61.883 | 60.634 | 15.401 / 15.833 / 16.059 | 282 | 0 | 0 |
| 2 [inactive](run-2-inactive/) | 9152 | 64.866 | 62.040 | 61.943 | 15.399 / 15.784 / 16.085 | 281 | 0.013 | 331.67 |
| 2 [monitor](run-2-monitor/) | 25116 | 64.769 | 61.705 | 61.008 | 15.420 / 15.889 / 16.106 | 252 | 0.488 | 580.72 |
| 3 [monitor](run-3-monitor/) | 30724 | 64.837 | 61.926 | 61.265 | 15.396 / 15.821 / 16.094 | 314 | 0.472 | 580.77 |
| 3 [inactive](run-3-inactive/) | 31444 | 64.798 | 61.689 | 60.221 | 15.418 / 15.871 / 16.088 | 402 | 0.000 | 331.93 |
| 3 [closed](run-3-closed/) | 26608 | 64.864 | 62.285 | 61.920 | 15.414 / 15.699 / 15.987 | 364 | 0 | 0 |

### Means across runs

| Mode | Present FPS ± sample SD | Host CPU % | GPU % | GPU °C | GPU W | APX CPU % ± SD | APX working MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Closed | 64.848 ± 0.023 | 6.21 | 2.60 | 42.22 | 26.66 | 0 | 0 |
| Inactive | 64.832 ± 0.048 | 6.81 | 2.63 | 42.17 | 26.66 | 0.007 ± 0.009 | 331.80 |
| Monitoring | 64.803 ± 0.049 | 6.98 | 2.93 | 42.21 | 26.78 | 0.480 ± 0.011 | 580.74 |
| Boost | Pending | — | — | — | — | — | — |
| Boost minimized | Pending | — | — | — | — | — | — |

Monitoring added approximately **249 MiB of summed working set and 0.474 percentage points of machine CPU** versus inactive. Peak sampled monitoring working set reached 591.79 MiB. This is the clearest engineering cost found. Mean presentation-rate changes versus closed were −0.016 FPS inactive and −0.045 FPS monitoring. Two sleep-paced runs with 25.2–40.2% dropped presents cannot resolve a gameplay effect.

Process-tree snapshots were sampled about once a second, excluding the first CPU baseline. CPU is normalized across 16 logical processors. The tree includes detected Electron descendants and native workers. Summed working sets can double-count shared pages, and short-lived or detached workers can escape the sample. Electron-only session averages were about 333 MiB and 0.037% CPU over a different window. They underrepresent worker cost. The independent PresentMon tree averaged approximately 0.075% CPU and 23.98 MiB across the six runs. The separate [collector smoke test](run-1-control/) covered startup and had fewer than 1,000 intervals, so it was excluded. Sampler PowerShell, CIM and nvidia-smi costs are included in host metrics but not isolated. CPU temperature and package power were unavailable. No collector-off causal estimate is available.

## Safety and restoration

Windows powercfg and the APX audit agreed on Atlas Power Scheme, GUID `11111111-1111-1111-1111-111111111111`. Windows High performance was available as `8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c`. Atlas was unchanged at every capture boundary and the final readback. There was no approved live transition. No system write or restoration occurred. Low control CPU load did not establish eligibility. No clocks, voltages, firmware or security settings were changed.

The full suite passed **189 tests, 0 failures, 0 skipped**. It includes isolated simulated interruption, verified restoration, conflicting external changes, stale plans and rollback with mock Windows adapters. Desktop type-check, Vite production build and Electron build passed with the existing Vite large-chunk warning. No APX release or publication. Real game comparisons, a manually approved transition, live restore and physical conflict handling remain open.

## Next engineering priorities

1. Profile the process and telemetry workers separately, reduce duplicate PowerShell activity and include descendants in displayed overhead.
2. Add explicit gameplay interval markers, swap-chain changes and focus/gap reports to the dashboard. Show presented and displayed frames separately.
3. Run the five-mode protocol on a permitted repeatable game benchmark. Compare matched temperatures and power plans, and keep skipped optimizations separate from verified changes.
