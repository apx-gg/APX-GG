# HT-001 · Hardware tuning capability and vendor compatibility report

13 December 2026, US Eastern · registry version 1 · local Windows desktop

**No physical tuning provider is enabled.** No clock, voltage, fan, power-limit or firmware write was requested. No vendor package, kernel component, private interface or redistribution dependency was installed. The capability table concerns APX on this configuration. Unsupported means there is no APX adjustment route. Unknown means evidence is absent. The schema also recognizes writable, permission-restricted and experimental classifications. No device action was assigned those statuses. An experimental profile is a local intent label.

## Physical read-only control

Windows 11 Pro build 26200, AMD Ryzen 7 5800X, NVIDIA GeForce RTX 5060, Windows display driver 32.0.16.2147, NVIDIA tool version 621.47. The Microsoft software adapter was also enumerated. Production Electron bundle with temporary profile, no controlled gameplay or load. Run `node --experimental-strip-types scripts/rig-tuning-check.mjs` after building. It subscribes through the real desktop preload, waits seven seconds, reads the shared collectors and inventory, then unsubscribes and quits. [Raw observations](rig-tuning-readings.json) at 2026-12-14 02:45:40 UTC. Clock, temperature and power samples vary naturally. Sensor accuracy was not independently calibrated.

| Registry ID | APX classification | Observed value or limitation |
|---|---|---|
| cpu.frequency | Supported read-only | All 16 Windows logical processor counters reported 3,801 MHz. Nominal frequency may remain constant. |
| cpu.effective | Unknown | No effective-clock provider |
| cpu.temperature | Unknown | No verified package sensor |
| cpu.power | Unknown | No package wattage |
| cpu.voltage | Unknown | No voltage reading |
| cpu.boost | Unknown | Windows policy does not establish hardware boost residency |
| cpu.limits | Unknown | No vendor power limits |
| cpu.adjustClock | Unsupported | No multiplier or clock setter |
| cpu.adjustVoltage | Unsupported | No voltage setter |
| cpu.vendor | Unsupported | No vendor-specific CPU tuning path |
| gpu.clock | Supported read-only | 2,527 MHz |
| gpu.memory | Supported read-only | 14,701 MHz as returned by the driver |
| gpu.voltage | Unknown | No voltage sensor in this provider |
| gpu.power | Supported read-only | 24.71 W |
| gpu.temperature | Supported read-only | 39.71 °C |
| gpu.margin | Supported read-only | 49 °C headroom. Signed T.Limit margin, never an absolute threshold |
| gpu.limit | Supported read-only | 145 W current reported setting |
| gpu.range | Supported read-only | 123–145 W reported bounds. No authorized writable range |
| gpu.default | Supported read-only | 145 W reported default |
| gpu.thermal | Unknown | No separate absolute operating threshold |
| gpu.fan | Supported read-only | 30% reported duty. RPM unavailable |
| gpu.controlFan | Unsupported | No control or mode change |
| gpu.adjustClock | Unsupported | No core offset |
| gpu.adjustMemory | Unsupported | No memory offset |
| gpu.adjustVoltage | Unsupported | No voltage curve |
| gpu.profile | Unsupported | No driver profile change |
| ram.frequency | Supported read-only | Both configured-speed fields reported 3,200 MHz. No live DRAM clock measurement |
| ram.configuration | Supported read-only | Two 16 GiB DDR4 modules |
| ram.timings | Unknown | No verified timing source |
| ram.xmp | Unknown | Cannot infer from speed |
| ram.expo | Unknown | Cannot infer from speed |

The Windows hardware inventory originally placed a storage fallback inside a PowerShell hashtable, preventing the complete inventory from loading. Moving that fallback before the hashtable restored module data. The new NVIDIA fields extend the existing query with narrower fallbacks for older drivers. NVIDIA documents [T.Limit as thermal margin](https://docs.nvidia.com/deploy/nvidia-smi/index.html). APX now keeps it separate from absolute limits and preserves the existing Game Boost three-degree proximity heuristic for diagnostics only.

## Official interface review

Generations below describe interface scope and examples. Public documentation does not establish a universal retail SKU or driver matrix for every call. Each feature requires its own runtime check. No undocumented fallback is approved.

| Interface and sources | Platform and dependencies | Read and potential write surface | Privilege, license and future verification |
|---|---|---|---|
| [NVIDIA NVAPI](https://developer.nvidia.com/nvapi/get-started) · [license](https://github.com/NVIDIA/nvapi/blob/main/License.txt) | Current Windows 10+ NVIDIA display drivers. GeForce and professional GPU coverage varies by function. Local RTX 50-series nvapi64.dll present. | Public GPU identification, clock, cooling and thermal queries. Certain display and driver profile APIs exist. No verified consumer frequency or voltage adjustment contract here. | Inspect driver interface versions and return codes under normal user permissions. Permissions can vary per operation. MIT terms for named SDK components require preservation of notices. Separate runtime distribution is unapproved. Any future profile change needs exact prior values and scope, fresh readback and verified restoration. |
| [NVIDIA NVML](https://docs.nvidia.com/deploy/nvml-api/index.html) · [reference](https://docs.nvidia.com/deploy/pdf/NVML_API_Reference_Guide.pdf) | NVIDIA data-center products on Windows and Linux with partial newer GeForce and RTX coverage. NVML DLL present. Only the installed Windows NVIDIA management tool was queried. | Per-device clocks, fan, power and thermal metrics. Some products expose power, clock and fan APIs. A reported bound cannot establish that a setter works. | Standard-user reads worked. Device setters may be restricted to administrator or root and may be unsupported. No NVML binary redistribution assumed. Match device UUID, query capabilities, mode and constraints, read back the actual setting, then restore the prior mode and value. A factory reset alone cannot guarantee restoration. |
| [AMD ADLX](https://github.com/GPUOpen-LibrariesAndSDKs/ADLX) · [compatibility](https://gpuopen.com/manuals/adlx/programming-with-adlx/adlx-programming-guide/specifications/compatibility/) | Windows 10+ SDK with compatible AMD Radeon driver. Current and legacy adapters expose different interfaces. No Radeon GPU on this host. | Performance metrics, display and graphics options. Selected devices have fan, power and GPU tuning interfaces. Availability depends on device and API revision. | Query interface availability, per-feature support and access results. Do not assume write privileges. SDK MIT notice requirements apply. The installed driver is separately governed. Snapshot the complete relevant state, including auto/manual mode. Require exact restoration and requery. |
| [AMD Ryzen Master Monitoring SDK](https://www.amd.com/en/developer/ryzen-master-monitoring-sdk.html) | Windows 10/11 x64, supported Ryzen and Threadripper processors, including recent Threadripper 9000 releases. Exact 5800X SDK compatibility was not verified. Requires AMD's platform package and dependencies. | Public monitoring subset covers processor and memory information. No authorized writable SDK was established. | Installation, privilege and redistribution terms must be confirmed against the specific AMD package. No service or driver installed. Future reads require an SDK-supported model, initialized provider and validated sample semantics. No restoration for reads. |
| [Intel Graphics Control Library](https://github.com/intel/drivers.gpu.control-library) · [license](https://github.com/intel/drivers.gpu.control-library/blob/master/License.txt) | Compatible Intel graphics driver on Windows. Check integrated and Arc devices individually. Performance and telemetry APIs require a 64-bit application. No Intel GPU tested. | Driver-dependent engine, power, memory, temperature, frequency and fan interfaces. Some products advertise tuning APIs. No verified writable support in APX. | Check driver/API versions, enumeration, access and per-device capability results. Intel platform restriction and notice, endorsement and binary-use conditions apply. No driver redistribution. Require an exact snapshot and verified mode/value restoration before considering writes. |
| [Intel XTU](https://www.intel.com/content/www/us/en/download/17881/intel-extreme-tuning-utility-intel-xtu.html) | Supported Windows versions, unlocked processors, compatible chipset, firmware and Intel package. Intel distinguishes the 7.14 line through 14th-generation Core from the 10.x line for supported Core Ultra Series 2 and later. Check exact SKU. | Intel's utility provides monitoring and tuning for supported systems. No public third-party control interface validated for APX. | No use of internal services, driver protocols or private command interfaces. Installation rights and package licensing do not grant APX integration permission. Redistribution, application verification and exact restoration remain unresolved. |
| [Windows CIM memory](https://learn.microsoft.com/windows/win32/cimwin32prov/win32-physicalmemory) · [processor inventory](https://learn.microsoft.com/windows/win32/cimwin32prov/win32-processor) · [power functions](https://learn.microsoft.com/en-us/windows/desktop/Power/power-management-functions) | Windows with corresponding CIM, SMBIOS and performance-counter providers across supported processor generations. Access and localized counters vary. | Inventory, configured memory speed and logical processor frequency. OS power policy remains in the independent Optimization Center. No documented universal voltage, fan or memory firmware writer established. | Local read access succeeded without requesting elevation. Use installed system components only. Check timestamps, compare inventory and reject absent readings. Existing power-plan readback and rollback remain separate. |

## Architecture and safety

- The four Windows graphics adapter probes check applicable inventory, driver-version presence and specific System32 files. Initialization is single-flight per adapter, with a 1.5-second response deadline, structured failure status and explicit shutdown. File presence cannot establish API compatibility. Files elsewhere may be missed. Ryzen Master and XTU are explicitly unavailable integrations. Vendor DLLs are never loaded into Electron.
- Shared Windows and NVIDIA workers supply all live values. Readings over five seconds old are unavailable. A 15-second watchdog supervises only the APX-owned NVIDIA query subprocess. Resource Intelligence controls subscriptions and protects active monitoring. No dedicated tuning worker runs at startup.
- The isolated journal at rig-tuning-v1.json uses recoverable local writes, serialized updates, up to 40 intent profiles and 100 transaction entries. A fingerprint includes registry version, OS, CPU, topology, RAM, graphics inventory, drivers and available firmware metadata. Incomplete or changed inventory calls for review. This fingerprint cannot uniquely attest a replacement with identical identifiers.
- Default, Custom, Efficiency, Performance and Experimental store intent only. The validated proposal set is empty until a provider supplies trustworthy constraints. No numeric presets are generated. No automatic startup application. Emergency disable persists. Clearing it cannot enable device writes.
- The internal transaction model accepts simulated observations only. It checks identity, original value, step and range provenance, exact approval, freshness, vendor thermal ceiling, ownership and restorability. Unresolved conflicts and missing sensors deny eligibility. Restart cancels unapplied requests and flags interrupted changes for recovery. Restoration requires the expected current value and identity. External changes remain untouched. No IPC can advance a transaction or invoke a physical setter. The model is scaffolding, not a validated safety controller.
- Lab and Optimization Memory retain their existing hardware and driver comparisons. Shared samples carry additional GPU readings to Lab, timestamp-aligned Frame Guard observations and receipt aggregates. Recovery ownership gates new Lab, Adaptive and plan actions while existing restoration paths remain available. Tuning IDs stay outside the Adaptive action registry. Third-party tuning tools cannot reliably be excluded yet. No tuning gain, stability score or automatic action is generated.

## Validation and remaining work

Fresh results were 279 tests passed, no failures, cancellations or skips. Desktop type-check, production frontend, Electron bundle, isolated Simple and Advanced navigation, receipt export and deletion, tracked diff checks and the Windows read-only control passed. The existing 583.51 kB LiveKit SDK warning remains.

Tests used simulated vendor failures, permission denial, missing drivers, timeouts, stale sensors, invalid ranges, changed identities, authorization, conflict handling, persistent profiles, cancellation, restart and restoration observations. No physical adjustment or rollback was attempted. Still required are hardware-specific SDK and license reviews, AMD and Intel GPU and Intel CPU controls on representative devices, independent sensor calibration, reliable conflict detection and independently approved verification and recovery testing. Stability Lab and AutoTune were not started.

