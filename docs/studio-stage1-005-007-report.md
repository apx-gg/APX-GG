# Studio Stage 1 tickets 005–007

Updated 2026-12-10. These tickets were completed in the requested order: output verification, persistence, then performance instrumentation and benchmark baseline.

## Status

| Ticket | Status | Evidence and remaining validation |
|---|---|---|
| ST1-005 — Preview-to-recording output | Needs validation | Compatibility synthetic scene was recorded by Chromium MediaRecorder, decoded from WebM, and checked at representative pixels. Physical gameplay/camera output, replay output, editor import, and Native output were not exercised. |
| ST1-006 — Persistent scenes | Needs validation | Scenes now live in the existing Electron Studio settings file with schema validation, legacy migration, atomic replacement, backup recovery, and unit tests. The desktop restart and physical camera replacement acceptance flow still needs a user-session check. |
| ST1-007 — Performance and OBS benchmark | Blocked on physical benchmark runs | Genuine Compatibility compositor and Native worker measurements are available. A short synthetic fixture was measured. No game, OBS, Native capture session, or sustained workload was run, so there is no matched performance comparison. |

## ST1-005 — Pipeline audit and output check

### Compatibility pipeline

The main preview obtains `desktopRecorder.getPreviewStream()`. When the scene needs composition, `StudioCaptureComposition` draws the primary video and visible camera, display/window, image, media, slideshow, color, and text layers in scene order to a fixed 1920×1080-coordinate canvas. Its `canvas.captureStream(0)` stream is returned to both the preview and the recording path. The composition applies crop, position, dimensions, opacity, rotation, mirroring, supported software filters, and layer ordering before the frame enters MediaRecorder. Selection outlines and resize controls are React/SVG preview UI and are not drawn into the composition.

For one untransformed primary video source, APX can skip the compositor and use the selected capture stream directly for both preview and recording. Output height and frame-rate constraints are applied to the primary video track; bitrate and supported container codec are passed to Chromium MediaRecorder. Chromium chooses the active encoder and rate control. The Compatibility audio mixer combines system audio and added microphones into one recording audio track; it does not produce isolated Compatibility tracks.

MediaRecorder emits chunks that are written to IndexedDB. `finishCapture` waits for outstanding chunk writes, restores preview constraints, finalizes the Library record, and verifies playable media. A selected recordings folder receives an additional copy. Replay saving selects buffered chunks and writes a separate Library item. Compatibility highlight markers use the active recording media time and are stored with the recording’s event markers; they do not trigger video encoding.

Changing preview size/zoom changes the presentation of the fixed canvas, not composition coordinates. During active Compatibility recording, hiding the preview pauses the preview element but keeps the composition running. Direct source edits can update the running composition when its layer identities and kinds remain stable.

### Native Experimental differences

Native uses the Windows capture worker and Media Foundation encode path. It captures one selected display or window, without the Compatibility scene compositor. It therefore does not preserve the Compatibility multi-source composition or source transforms. Native preview is a separate low-rate capture preview. Native is experimental and the app does not silently switch engines during an active recording.

The Native worker writes fragmented MP4 and reports media-clock ticks, submitted frames, pool drops, rate limiting, encoder queue bytes, encoded sample counts, repeated frames, output bytes, audio tracks, and hardware encoder status. Native pause/resume, replay, and markers are worker-clock driven. A worker failure and physical crash-recovery recording were not induced as part of this ticket.

### Synthetic decoded output

`npm run test:studio-output` created synthetic source canvases, fed them through the production `StudioCaptureComposition` and Chromium MediaRecorder, paused and resumed, then decoded the resulting WebM in Chromium. This validates the actual Compatibility composition-to-container pixels rather than only React UI state.

| Measurement | Observed value |
|---|---:|
| Container | WebM / VP8 |
| Decoded output | 1280×720 |
| File size | 47,107 bytes |
| Synthetic input FPS | 30.3 |
| Synthetic compositor FPS | 28.9 |
| Input frames missed by the composition video element | 0 |
| Average composition draw cost | 1.37 ms |
| Pixel checks | 9/9 passed |

Representative decoded pixels matched the intended composition: background `[23,71,192]`; overlapping 50% layers `[134,82,49]`; rotated magenta `[255,0,254]`; horizontally mirrored green `[0,255,1]` and red `[255,1,0]`; the point outside the camera returned to the blue background. The scene text region contained 637 bright pixels. These values describe the generated fixture only; they are not a gameplay performance benchmark.

The integration check does not exercise a physical display or camera, IndexedDB Library registration, replay saving, highlight persistence, or Editor import. Preview minimization during real capture and Native preview/recording parity remain manual checks.

## ST1-006 — Persistent scene configurations

Scene arrangements are stored in the existing `%APPDATA%` Studio settings file through the StudioManager IPC boundary. The scene payload has a schema version and stores scene order, active scene, fixed 1920×1080 composition canvas, source IDs/types/names, resource IDs, transforms, crop, rotation, mirroring, opacity, visibility, locking, and layer order. Existing `localStorage` arrangements are accepted as an unversioned migration input. Legacy duplicate source IDs across copied scenes are repaired so each saved source has an independent ID.

Writes are debounced in the renderer and serialized with Studio settings writes. The settings file is replaced through a flushed temporary file and atomic rename; the previous valid file is retained as `.bak`. Invalid scene payloads are rejected by runtime validation. Invalid JSON recovers from the backup when available; with no valid backup, the damaged file is quarantined and defaults are restored. The localStorage fallback remains available if the desktop settings service is unavailable. Scene duplication now creates new source IDs and shares referenced media/device resources rather than copying original media.

Restored camera and display/window sources are not automatically activated. Their saved resource IDs remain attached to the scene. Properties expose a manual camera replacement or capture reconnection action that preserves the source transform. A disconnected camera is marked unavailable in the Sources list. Scene switching preserves active resources referenced by the other scenes; removing a source only releases resources no longer referenced by any scene.

Automated coverage includes serialization, migration, duplicate-ID repair, validation, order/active-scene preservation, atomic replacement, backup recovery, and corrupt-file quarantine. Actual process restart and physical device reconnect are outstanding validation.

## ST1-007 — Instrumentation and baseline

### Telemetry implemented or verified

| Metric | Availability |
|---|---|
| Compatibility source FPS | Measured from HTML video frame callbacks while the compositor is active. |
| Compatibility compositor FPS | Measured from completed composition frames. |
| Compatibility source frames missed | Measured from gaps in `presentedFrames` from the compositor’s input video element. This does not measure frames dropped by the game’s capture driver before Chromium receives them. |
| Compatibility composition cost | Measured average canvas draw duration over a rolling window. This is compositor cost, not full GPU/preview presentation cost. |
| Compatibility encoded FPS / encoder queue / hardware encoder / dropped encoded frames | Unavailable through the current Chromium MediaRecorder API. |
| Native capture and encoded FPS | Measured from consecutive native worker frame/sample counters and media-clock deltas. |
| Native drops, repeated frames, encoder queue, written bytes, audio tracks, hardware usage | Reported by the Native worker; hardware is shown as confirmed only when the worker reports hardware use. |
| App/system CPU and system/app memory | Available from StudioHardware’s Windows process and OS samples. |
| GPU utilization and GPU memory | Unavailable in APX’s current runtime telemetry. |
| Recording A/V drift and finalization time | Not currently measured. |

The Capture Performance Statistics dock reports unavailable values explicitly. It does not infer Compatibility hardware-encoder usage or fabricate FPS/drop counts.

### Machine baseline sample

Read from the current Windows development machine on 2026-12-10:

| Item | Observed baseline |
|---|---|
| APX | Version 0.3.1, working tree based on commit `050053d` |
| OS | Windows 11 Pro, build 26200, x64 |
| CPU | AMD Ryzen 7 5800X, 8 cores / 16 logical processors, reported max clock 3801 MHz |
| GPU | NVIDIA GeForce RTX 5060, driver 621.47 (NVIDIA utility; WMI version `32.0.16.2147`) |
| Display | 1920×1080 at 240 Hz |
| System memory | 31.9 GiB visible; 18.8 GiB free at sample time |
| GPU idle sample | 0% utilization, 442 MiB / 8151 MiB memory, 40.14 °C |
| Recording storage | Not confirmed. Workspace is X: (NTFS, 965.8 GB total / 715.8 GB free). C: had 86.1 GB free; D: had 28.9 GB free. |
| Recording settings | Not confirmed for a physical benchmark session. |

The GPU sample is a single idle reading, not an application recording load. CPU/GPU workload behavior, sustained capacity, and the recording destination device were not measured. The OBS executable is installed but no OBS process was running during the check.

### Benchmark scenarios

| Scenario | Result |
|---|---|
| A. Gameplay without recording | Not run |
| B. Gameplay with OBS | Not run |
| C. Gameplay with Compatibility | Not run; synthetic compositor test is not gameplay |
| D. Gameplay with Native Experimental | Not run |
| E. Recording with preview disabled | Not run on physical capture |
| F. Gameplay plus one camera | Not run |
| G. Gameplay, facecam, and handcam | Not run |
| H. Replay buffer while gaming | Not run |

No APX-versus-OBS performance claim is supported by this data.

## Physical validation still required

1. Open the packaged or local APX desktop app. Create Gameplay and a second scene; add a game/display/window source, one webcam, handcam, and text. Position and transform them, close APX, reopen it, and verify scenes, order, transforms, visibility, and locks.
2. Disconnect a configured camera. Verify the layer stays in place and reports unavailable. Reconnect or select a replacement and confirm its transform is unchanged. Repeat for the selected display/window source.
3. Record 60 seconds of gameplay with facecam and handcam at the configured output settings. Decode the resulting file, confirm the same visible composition and no editing handles, and import it into Editor.
4. During recording, resize the APX window, change preview zoom, minimize APX, switch tabs, and disable preview. Verify recording continues with unchanged output composition.
5. Pause and resume recording. Mark a highlight, save a replay while full-session recording is active where supported, stop, reopen Library, play both results, confirm marker timestamps, and import them into Editor.
6. Run game scenarios A–H in the benchmark table. Use the same gameplay segment, capture source, output resolution/FPS, video codec, hardware encoder and quality, audio inputs, storage volume, and game graphics settings. Record APX version, commit, game, settings, average FPS, 1% lows, frame-time percentiles, process/system CPU, GPU utilization/memory, dropped frames, output bitrate, and recording stability. Repeat runs and report differences where encoder settings cannot match.
7. Record for 30 minutes and two hours. Check audio/video sync and file playback. Disconnect/reconnect camera and microphone, save a replay during capture, minimize/resize the app, terminate the worker during recording, restart APX and verify recoverable footage, test a nearly full recording drive, and time finalization.

Do not mark Stage 1 recording foundations production-ready until these physical checks and matched OBS runs have passed.
