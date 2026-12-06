# APX Studio architecture audit

## Existing application

- The product is a React 19 + TypeScript application built with Vite. `src/App.tsx` uses React Router with `/app` as its desktop and web application base. `AppShell` owns authenticated navigation, presence, appearance initialization, and shared dialogs.
- `src/layout/navigation.ts` is the single source for sidebar destinations. Gameplay Analysis currently resolves to `SectionPlaceholder`; My Clips resolves to `src/pages/ClipsPage.tsx`.
- APX Clips is a Supabase-backed publishing library. `src/services/clips.ts` writes clip metadata to `apx_clips`, uses the private `apx-clips` storage bucket, supports resumable uploads, and signs playback URLs. It is not a local recording library or a capture engine. The clip collections migration already exists.
- APX Overlay is an Electron companion window. `electron/OverlayManager.ts` owns global shortcuts and persists local overlay settings in the Electron user-data folder. It is a suitable pattern for local preference persistence, but recording must not be routed through the overlay.
- `electron/capture/ScreenCaptureManager.ts` implements the user-selected display/window flow for `getDisplayMedia` screen sharing. It acquires consented screen sources for the existing sharing feature; it does not record or encode gameplay.
- Electron 45 runs the main renderer with `contextIsolation`, `nodeIntegration: false`, and `sandbox: true`. `electron/preload.ts` exposes a narrow `contextBridge`; `electron/main.ts` validates trusted sender, main-frame, and origin before handling privileged IPC.
- The web and Electron clients share the same React renderer. Browser builds intentionally have no native capture bridge. Native-only capabilities must be explicitly gated instead of simulated in the web app.
- APX appearance uses CSS custom properties in `src/index.css`, including the user accent, theme, contrast, and reduced-motion support. Studio can reuse those semantic tokens and opt into a darker workspace without hardcoding a separate theme system.
- Studio now has a browser IndexedDB catalog for browser captures and a separate Electron folder catalog that scans a user-selected folder. The Electron catalog can list files, but the native capture/replay engine is not packaged and Electron does not expose those files to the browser editor yet. Studio editor projects and imported browser media are persisted in IndexedDB.

## Current Studio editor scope

`src/studio/StudioVideoEditor.tsx` provides a non-destructive browser editor with saved projects, a multitrack timeline, trim/move/split/ripple/duplicate operations, text overlays, fade controls, audio gain/mute, playback controls, manual fit/fill framing with scale/position/rotation/opacity, and a highlight-montage helper. The preview uses the same composited canvas as export, so framing, overlays, opacity and fade-to-black effects are reflected; Fit/Half/Full changes preview render resolution while export renders at the project output resolution. Timeline clips, ruler marks, and grid lines are rendered only within the visible scroll window. Visible video clips get a four-frame filmstrip and still-image clips get a thumbnail on demand, with at most two timeline media decodes active at once; previews are small and temporary and do not modify source media. Small audio assets (up to 8 MiB and 90 seconds) get decoded peak waveforms; larger audio skips waveform decoding to bound memory use. The media bin supports search, media-type filters, name/type/recent sorting, thumbnails, duration, and available resolution metadata. Its export dialog stores output resolution, aspect ratio (including custom dimensions from 320 to 7680 pixels), frame rate, quality and available WebM codec preferences with the project. Canvas export is capped to a 4K landscape/portrait pixel area before allocation, and exports through browser canvas and `MediaRecorder`, with progress, cancellation, and output validation. Editor model behavior is covered by `tests/studio-editor-model.test.ts`.

This is not yet the complete native Studio pipeline. Electron recording controls correctly report that native recording is unavailable; Electron recordings cannot be opened in the editor. Browser APX recordings are materialized as a Blob for editing, and the current export path is browser-rendered and real-time rather than a hardware-accelerated native encoder. Long-session memory use, 4K exports, 60-minute exports, and 150-minute source handling have not been validated. The editor does not yet provide waveforms for larger audio assets, independently captured game/microphone tracks, proxies, direct crop handles, or crossfade/dissolve transitions. Do not describe those capabilities or performance targets as shipped.

For a production native encoder, run the media work outside the renderer and keep the existing consent and local-file boundaries. Electron recommends a utility process for CPU-heavy or failure-prone work: [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model). If FFmpeg is selected, its build configuration and distribution must be reviewed against its [license requirements](https://ffmpeg.org/legal.html).

## Recommended Studio boundary

Windows capture and encoding should run in a dedicated native process, not the React renderer and not the APX Overlay. The initial Windows implementation should use consented Windows Graphics Capture items, a bounded Direct3D 11 frame pool, Media Foundation hardware transforms where available, and WASAPI audio capture. The UI receives a typed status stream through the Electron main process; the renderer cannot choose executable paths, send shell commands, or address arbitrary filesystem paths.

The Electron main process should own:

1. Starting and supervising the packaged capture worker only after the user starts recording or replay.
2. Validating a small versioned JSON IPC protocol and rejecting malformed, oversized, or unknown messages.
3. Native dialogs for output folders and capture-source selection.
4. Atomic local settings persistence under the APX user-data folder.
5. Local recording discovery and explicit file operations.
6. Global hotkeys with collision reporting and safe unregister on shutdown.

The renderer should own onboarding, workspace layout, playback/editing controls, and presentation of real worker status. Supabase remains the opt-in sharing destination; recording and replay files stay local unless the player chooses to upload them through the existing Clips flow.

macOS capture is not currently implemented. A future macOS worker should use ScreenCaptureKit, VideoToolbox, and Core Audio behind the same validated protocol. Until then, web and macOS interfaces must explain that native recording is unavailable rather than presenting working capture controls.

## Implementation phases

1. Local Studio preferences, resumable onboarding, capability reporting, and recording-folder/library management.
2. Windows native capture worker with bounded queues, hardware capability enumeration, crash-safe recording output, audio synchronization, and explicit failure states.
3. Shared recording/replay pipeline, local highlight metadata and global hotkeys.
4. Local editing/export workflow and optional handoff to the existing APX Clips uploader.
5. Windows packaging and real-device performance, stability, compatibility, and audio-drift validation. Do not state the performance targets as guarantees before measurement.

The user-provided Studio brief ends in the middle of the highlight metadata list (`Unique highlight`), so subsequent requirements beyond that point were not available in the attachment.
