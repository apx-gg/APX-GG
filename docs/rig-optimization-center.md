# ADV-007 capability audit · 2026-12-13

Pre-implementation review of recovered tree 050053d with local changes. The Adaptive registry had one Windows power-plan transition. Windows startup already had separate explicit transactions. Lab, Memory and Guard correlate by plan and configuration. Existing Windows and NVIDIA samplers, process monitor and hardware inventory remain the sources of truth.

## Interface decisions

| Capability | Classification and prerequisites | Limits and recovery |
|---|---|---|
| Existing Windows plan | Executable with user rights where Windows allows switching | Verify active GUID, restore only with ownership. |
| Processor minimum | Supported with additional permissions where required | One AC or DC value on a private inactive copy. Never edit the source. |
| Processor maximum | Same, require readable bounds on x64 Intel or AMD | A higher floor or ceiling can increase heat. |
| Boost mode | Conditional, only recognized documented indices and readable policy | Firmware, SKU and OS decide effectiveness. No multiplier or voltage change. |
| Energy preference | Conditional, Windows policy only where exposed | Index readback cannot establish CPPC or HWP behavior. |
| Game scheduling | Advisory | No control over game threads, priority, affinity, cores or vendor firmware. |
| GPU inventory and driver | Read-only Windows inventory | No model-name guesses for integrated/discrete identity. Unknown when adapter metadata cannot establish class. |
| NVIDIA | Read-only installed driver telemetry | Use the existing driver tool. NVML availability and privileges vary. No bundled binary. |
| AMD | Read-only Windows counters | ADLX installation, SDK agreement and distribution review required for a native extension. |
| Intel | Read-only Windows counters | IGCL needs a compatible Intel driver and SDK license review. No vendor extension shipped. |
| Application GPU preference, quality and presentation options | Advisory | DXGI adapter ordering is for an application's own device creation. Use Windows Graphics settings and restart the game. |
| GPU bottlenecks and power | Read-only where exposed | No driver profile edits, tuning or power-limit writes. |
| Displays, current resolution and modes | Read-only Windows enumeration | Current topology only. |
| Refresh transition | Conditional Windows interactive desktop, same resolution and format, single active display | Explicit review, test mode, temporary preview and timeout. No changes during detected games or capture. |
| HDR | Read-only with advanced color capability query | Unsupported drivers or versions leave capability unknown. |
| VRR | Advisory | No verified per-display enabled-state provider. Tearing support alone is insufficient. |
| Physical RAM, commit, paging and module speed | Read-only Windows counters and inventory | Working sets may overlap. Page reads can include mapped files. No cleaners or BIOS changes. |
| Game installation drive, space, type, health and activity | Read-only with a resolvable volume and Windows storage provider | Unmapped or composite drives can lack physical details. Manual moves only. |
| Game Mode, HAGS, graphics preferences and capture | Existing audit readings, advisory writes | Verify through Settings. HAGS changes can require reboot. Restart games after graphics changes. |
| Startup | Existing verified user startup control only | Protected entries excluded, next login, restore through existing history. |
| Background application profiles | Local preferences, explicitly confirmed graceful close only | No forced termination, no automatic closure, no restoration guarantee. |
| Game settings | Advisory | Compare recorded settings, objective, VRAM and controlled trials. No configuration file writes. |
| Hardware clock, voltage, firmware, security and undocumented driver changes | Unsupported | No execution routes. |

## Documentation and licensing

Use only installed Windows components and APIs under the host OS license. No SDK runtime redistribution or new vendor dependency is assumed. Windows policy or access denial must fail closed without elevation. No vendor license grants for redistribution are implied.

- [Windows power management](https://learn.microsoft.com/en-us/windows/desktop/Power/power-management-functions), [powercfg](https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options), [boost policy](https://learn.microsoft.com/en-us/windows-hardware/customize/power-settings/options-for-perf-state-engine-perfboostmode).
- [Display mode testing](https://learn.microsoft.com/en-us/windows/desktop/api/winuser/nf-winuser-changedisplaysettingsexa), [display capability queries](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-displayconfiggetdeviceinfo), [Windows SDK structures](https://github.com/microsoft/win32metadata/blob/main/generation/WinSDK/RecompiledIdlHeaders/um/wingdi.h).
- [DXGI application adapter selection](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_6/nf-dxgi1_6-idxgifactory6-enumadapterbygpupreference), [DXCore properties](https://learn.microsoft.com/en-us/windows/win32/api/dxcore_interface/ne-dxcore_interface-dxcoreadapterproperty), [Windows graphics settings](https://support.microsoft.com/en-au/windows/hardware/display-graphics/optimizations-for-windowed-games-in-windows-11).
- [NVML](https://developer.nvidia.com/management-library-nvml), [AMD ADLX](https://gpuopen.com/adlx/), [Intel graphics control library](https://github.com/intel/drivers.gpu.control-library), [graceful close](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.closemainwindow).


## Implementation and evidence · 2026-12-13

My Rig → Optimization Center opens eight sections in Simple and Advanced. Use Advanced → Processor while idle to prepare one inactive change. Choose the matching power source and run a fresh baseline plus the named candidate in Lab. Discarding a prepared plan requires confirmation. Keep the copy installed while using its evidence. A copy can be prepared for either source, but only tested on the matching source. Maximum four tracked copies and twelve enumerated plans. Activation uses the existing Windows plan transaction, verified rollback and recovery journal. No game thread changes.

Only single-policy activation is new to Adaptive. Observe remains the default. A current policy fingerprint, exact grant, compatible objective and sufficient controlled Lab pairs are required. Lab keeps the original and copy hashes in its configuration. Memory separates configurations. Frame Guard observes the game during the transaction, and receipts distinguish controlled runs, gameplay and manual desktop operations. Display previews and application closure never qualify as controlled performance evidence or automatic actions. Manual records are bounded to 150 entries and app rules to 100. Receipts have their own retention controls.

### Physical Windows checks, read-only

| Capability | Result on this PC | Execution and remaining checks |
|---|---|---|
| Active plan and architecture | AMD x64, AC online, High performance 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c, 344 readable AC and DC indices | Unchanged after checks. Intel x64 simulated only. Other architectures blocked. |
| Processor minimum | AC 100, DC 5 | Inactive copy and verified activation conditional on permissions. Physical write pending. |
| Processor maximum | AC 100, DC 100 | Same restrictions. Bounds cannot cross. |
| Processor boost | AC 2, DC 2 | Conditional indices 0, 1, 2 only. Platform implementation unverified. |
| Energy preference | AC 0, DC 0 | Conditional 0–100. No assumption of actual clock behavior. |
| GPU and driver identity | DXCore reported discrete NVIDIA GeForce RTX 5060 and software Microsoft Basic Render Driver | Read-only. Integrated and hybrid cases pending. Driver version inventory reused. |
| GPU utilization, VRAM, power and thermal data | Shared existing providers | Read-only where available. No workload validation. AMD and Intel GPU validation pending. |
| Per-game GPU adapter, graphics quality and driver preference | Audit and advisory | No executable third-party driver profile transitions. |
| Resolution and refresh | One 1920 × 1080 display at 240 Hz. Enumerated 59, 60, 100, 119, 120, 144, 165, 200 and 240 Hz | Windows CDS_TEST accepted 120 Hz. Readback stayed 240 Hz. Actual preview and timeout require approval. |
| HDR, VRR, multiple displays | HDR capability flag false, VRR unknown, one active display | Read-only HDR capability. VRR advisory. Multi-display preview blocked. |
| Physical RAM, modules, game and background working sets | Shared inventory and process samples | Read-only. No physical gameplay validation. Working sets can overlap. |
| Commit pressure | 43.57% in one counter sample | Read-only. One sample cannot establish sustained pressure. |
| Page reads | 1.99 per second in one sample | Read-only. Includes file-backed activity. |
| Installation drive, drive type, free space and health | C reported healthy SSD with 78,596,034,560 bytes free. D and X reported free space with media and health unavailable. | Read-only. Game path matching simulated. Missing mappings stay unavailable. |
| Disk activity and event association | C busy 0.26% in one sample | Per-volume samples read-only. Guard event overlap uses system activity and cannot identify the responsible drive. |
| Game Mode, HAGS, application graphics and background capture | Existing audit only | Advisory. Check OS UI for actual state. Restart game after graphics changes and plan for reboot after HAGS. |
| Startup | Existing user startup transactions | Manual, next sign-in. Simulated regression only. |
| Background rules, exception paths and close | Per-game approval with global exception veto | Manual for eligible Spotify, VLC, MusicBee and foobar2000 user processes. Revalidate path and start time. No physical closure, automatic close, forced termination or undo. |
| Game resolution, quality, cap and installation advice | Conditional on recorded profile, objective, available telemetry, Guard observations and controlled evidence | Advisory only. No file edits or automatic moves. |
| Scheduling, hardware tuning, firmware, RAM cleaning and security changes | No execution route | Unsupported. |

Sustained indicators require 20 distinct sampled seconds in the most recent 30 seconds at or above 90% physical RAM or commit, 95% GPU, VRAM or disk utilization. These are review thresholds. Hardware telemetry may include other applications. Counter availability varies with locale and driver. No additional persistent sampler was installed.

### Automated validation

263 tests passed, zero failed, cancelled or skipped. Desktop TypeScript, frontend production build, Electron bundle, isolated Simple and Advanced navigation with capability refresh, receipt export and deletion, and tracked diff whitespace checks passed. Vite reported the existing DirectVoiceControl chunk at 578.23 kB. Tests use simulated adapters for configuration writes, denial, stale authorization, conflicts, interruption, rollback and receipt persistence.

### Physical validation still required

Use a disposable Windows account and explicit operator approval for physical changes. Record the full source and candidate policy indices before and after. Test each knob independently on Intel and AMD machines on the appropriate AC or battery source. Repeat matched gameplay runs with stable conditions, inspect Guard, Lab, Memory and receipts, then verify original plan and unchanged unrelated settings. Check protected workloads, interrupted recovery, external edits and denied access. No physical performance gain has been established.

Test an idle single-screen desktop with an alternate recovery display available. Reject, time out and accept separate previews. Verify rollback after UI interruption and confirm external mode changes are preserved. The helper can attempt restoration only while it survives and ownership still matches. Abrupt machine or helper termination requires checking Windows display settings. Confirm exclusion of active recording and gameplay, multiple screens and hot-plug behavior. Detection relies on APX workload and game visibility. Validate graceful close on a disposable media session with no unsaved work, including cancellation, PID reuse, exceptions and a client that declines to exit.

An interrupted preparation may leave an inactive copy. Inspect the recorded GUID in Windows before cleanup. APX does not delete unverified copies or overwrite an externally changed original. Permissions, hardware effectiveness and end-to-end restoration still require physical checks.
