# APX master implementation tracker

Baseline reviewed against integration commit `1f26a53`, the working tree, the 103 supplied sections, and the existing Windows validation reports. The supplied attachment ends midway through §103 after “Correct”. The entries below cover the requirements supplied through that line.

**Complete** means the behavior in the section is implemented and directly verified. **Partial** means some requirements in the section are working and additional implementation remains. **Needs refinement** means the main function works and usability or efficiency work remains. **Needs validation** means the implementation exists and important behavior still needs evidence. **Not implemented** means the requested capability is absent. **Blocked** identifies a specific external prerequisite. An evidence item beside a partial section verifies only that item.

> Status is a development assessment. Native remains Experimental.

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
| 65 | My Rig workspace | Needs refinement | Six views exist with measured hardware, tools and preferences. Device naming, bounded performance charts and stronger dashboard acceptance remain. |
| 66 | Device persistence/history | Needs validation | Capture profile, manual output and Gameplay Mode use local settings and bounded atomic history. Apply and rollback verified; full restart and hardware-change tests remain. |
| 67 | Monitoring overhead | Partial | Resource sampling is cached, hardware inventory is deduplicated and hidden panels stop polling. Measure overhead and expand event-driven hardware invalidation. |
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
