# Settings, My Rig and Studio validation

| Area | Main files |
| --- | --- |
| Settings routing and search | `src/pages/SettingsWorkspace.tsx`, `src/pages/settingsCatalog.ts`, `src/pages/auth/SecuritySettingsPage.tsx`, `src/components/APXPreferencesSettings.tsx` |
| Device shortcuts | `src/components/OverlaySettingsPanel.tsx`, `src/overlay/keyCapture.ts`, `electron/OverlayManager.ts`, `electron/main.ts`, `electron/preload.ts` |
| Shared hardware and Studio settings | `src/pages/RigPage.tsx`, `src/platform/desktop.ts`, `electron/studio/StudioManager.ts`, `src/studio/recordingProfile.ts` |
| Editor and materials | `electron/studio/StudioWaveform.ts`, `src/studio/StudioVideoEditor.tsx`, `src/studio/editorTypes.ts`, `src/studio/editorShortcuts.ts`, `src/lib/preferences.ts`, `src/index.css` |

Settings categories have separate routes and content. Account preferences retain their existing account storage. Hardware, folder, material and shortcut choices stay with the device. Categories with no working service are omitted from Settings search.

Previously, the shortcut input saved free-form text on blur, the desktop wrote settings before testing OS registration, and it removed existing registrations while trying to rebuild them. Native replay also owned a separate fixed registration. The current editor captures accelerator combinations, checks duplicates and Windows registration, then commits the preferences. A failed change leaves existing registrations in place. Native replay, Native recording and highlight shortcuts run through the desktop registry. Marker and snapping shortcuts are local to Editor.

My Rig uses the same Studio hardware service and output recommendation function as recording settings. Compatibility supports Gameplay First, Balanced, Creator First and manual output. Native remains fixed at H.264 1080p with a 60 fps cap. The Windows fixture reported an NVIDIA GeForce RTX 5060, Microsoft Basic Render Driver, 8 physical cores, 16 logical processors, one 240 Hz display, three volumes and 11 active audio endpoints. The optional Native calibration submitted 300 frames in about 5 seconds, identified a hardware encoder and decoded the resulting footage. This fixture also applied the recommended Compatibility profile and restored the previous manual output. Live GPU utilization, memory speed and wider workload policies remain open.

The Editor streams local audio through FFmpeg and caches bounded peaks by source, stream and range. The Source audio streams inspector identifies the streams in a registered recording and decodes the selected stream independently. The Windows fixture decoded a Native recording's second stream and distinguished an intentionally silent track from a tone track. Timeline playback and export still use the current project mix. Independent embedded-track mixing, long-file profiling, transition editing and full track controls remain open.

The Windows fixture verified Native Capture → Library → Editor, three saved highlights from separate controls, the M sequence-marker action, real audio waveforms, field-focused Settings search, a live overlay preview, and device telemetry. It also relinked source media and restored the project, zoom and playhead after renderer reload. An earlier desktop fixture exercised both rebound shortcuts while the main app window was minimized and verified collision rejection. The renderer build, desktop TypeScript and 74 automated tests passed.

Real gameplay, multi-monitor and DPI changes, macOS, voice and capture continuity during broad live navigation, multi-hour waveform performance, and matched OBS and export benchmarks still need physical testing. All [Native release gates](studio-native-recording-implementation.md#validation-and-release-gates) remain in effect. Earlier overlay measurements and capture-path results are in the [overlay validation report](gaming-overlay-validation.md).
