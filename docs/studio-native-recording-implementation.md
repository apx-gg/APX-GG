# APX native recording engine checkpoint

The [capability expansion](#native-capture-capability-expansion) records the current implementation and its validation. The earlier sections describe the checkpoints that led to it.

## Architecture decision

| Area | libobs | Dedicated engine selected for APX |
| --- | --- | --- |
| Development and reliability | Mature scene graph, capture plugins, muxing, audio routing, replay, and device handling. Integration still requires a native host and release QA. | APX owns lifecycle, timestamping, recovery, and device compatibility. The existing GPU capture diagnostic gives us a starting point. |
| Performance | Established GPU composition and hardware encoders. A matched benchmark is required to compare overhead. | Direct capture can retain D3D11 surfaces, use hardware color conversion and avoid scene composition. Media Foundation chooses the current encoder. |
| Audio and replay | Existing mixing, track routing and replay capabilities. | WASAPI devices, a shared clock, and a bounded, keyframe-indexed encoded packet buffer must be built and validated. |
| Licensing and distribution | OBS Studio and the Electron-oriented obs-studio-node integration publish GPL-2.0 licensing. Integrating libobs would require a distribution decision and review of the exact components shipped. | Uses Windows platform APIs. No libobs or FFmpeg binary is added to the distribution. The development MKV path uses separately configured tools. Review codec and exact tool build terms before packaging. |
| Maintenance | Upstream handles much of the capture ecosystem. APX would carry integration, plugins, and version compatibility. | Smaller first-party Windows boundary, with greater long-term QA responsibility across drivers and devices. |

The dedicated design fits APX's current distribution constraints and its existing D3D11 work. Keep Electron as the settings and lifecycle client. Put capture, encoding, timestamp handling and muxing behind worker capabilities. The intended capability reporting needs to describe the initialized encoder, adapter and profiles, alongside actual counters and unsupported fields. AMF, Quick Sync and VideoToolbox can sit behind this contract after the Windows path is validated. The current preview uses a single Windows Media Foundation sink and does not implement those provider interfaces.

Sources: [OBS Studio](https://github.com/obsproject/obs-studio), [obs-studio-node](https://github.com/streamlabs/obs-studio-node), [Windows Graphics Capture](https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture), [WASAPI loopback](https://learn.microsoft.com/windows/win32/coreaudio/loopback-recording), [NVIDIA Video Codec SDK](https://developer.nvidia.com/video-codec-sdk), [FFmpeg licensing](https://www.ffmpeg.org/legal.html).

## Engine checkpoint

The standalone worker accepts a window handle and an explicit stop signal. WGC supplies D3D11 textures. The worker converts to NV12 on the GPU, uses a bounded pool and publishes a finalized H.264 MP4 after Media Foundation reopens it and checks codec, dimensions, duration and sample availability. The MKV route stream-copies the verified MP4, checks the Matroska metadata and decodes a frame before publication. It retains the MP4 if Matroska finalization fails. Both output routes refuse to replace an existing destination.

Development IPC requires the trusted main renderer, an explicit local worker configuration and a native save dialog. This path targets the APX window only. The ordinary Studio controls use the existing recorder. The standalone worker uses fixed 1080p output with a 60 fps cap. Content changes determine WGC delivery. The worker currently rejects a resize or a delivery stall, and a static window can trigger that stall. Frame counters represent acquired, submitted, rate-limited and pool-drop counts, distinct from total platform capture drops.

## Validation and status

- **Implemented and tested.** Native H.264 window capture through a separate process. The actual Electron IPC flow canceled at the picker, rejected a second concurrent start, stopped and finalized capture, and rejected reuse of an existing destination. FFprobe found 254 frames at 1920 × 1080 with a 4.750-second MP4 duration. FFmpeg decoded after a seek to three seconds. The MKV IPC run produced a 4.700-second 1920 × 1080 file with 175 decoded frames. A seek to three seconds decoded frames with a 1 ms output timebase.
- **Partially implemented.** Hardware-eligible Media Foundation H.264 with GPU-backed input and bounded conversion buffers. On the RTX 5060, the recording worker PID used 3.80%, 4.40%, and 6.55% of the Windows VideoEncode engine in a separate selected-window run. The preview does not expose an authoritative initialized encoder identity. Direct NVENC selection is open. The current counter summary is available after stop, and is not live telemetry.
- **Unsupported in this checkpoint.** WASAPI, isolated audio tracks, audio synchronization, multi-source GPU scenes, continuous replay, live GPU and frame-drop metrics, storage and device health integration, and production Booth routing. The ordinary Studio foundations continue using Chromium.
- **Outstanding validation.** Real gameplay, physical devices, sustained or background capture, failure recovery under low storage, and a matched OBS performance comparison.

Both TypeScript checks and the native compiler build passed. All 39 existing Studio tests passed with temporary files on D:. One prior run on C: hit the export disk-space guard.

## Physical hardware and benchmark procedure

1. Use the same Windows driver, game build, scene, resolution, frame rate, H.264 bitrate or quality target, audio configuration and storage volume for APX and OBS. Capture a no-recorder baseline. Run the same sequence at least three times per recorder.
2. Record a reproducible Rainbow Six Siege and Call of Duty session in borderless and fullscreen modes. Repeat for window and display capture. Review fast motion and frame pacing, and compare the recorded frame count and duration to the capture interval.
3. After native audio and composition are available, record a physical microphone, system audio and a webcam. Use an audiovisual sync cue at the beginning and end. Mute, re-route and unplug a device mid-session. Verify isolated tracks individually with FFprobe and playback. Repeat with simultaneously visible sources and scene switching.
4. Once replay is wired, save replays near and well past the configured duration while capturing. Seek through each replay, verify exact duration and sync, and confirm highlights remain independent. Repeat across workspace switches, minimization and a long recording.
5. Exercise low storage on a disposable volume, source closure, renderer reload and worker interruption. Preserve originals and check which files can be recovered. Confirm unfinished output is never published as complete.
6. Record average gameplay FPS, 1% low FPS, frame-time distributions, process CPU and memory, GPU and encoder utilization, dropped frames, output bitrate and visual quality, and measured A/V drift. Report test configuration and actual results per recorder.

The local pre-change copies of the native and Electron Studio source are in D:/APX-Native-Recording-Checkpoint.


## Reliability and WASAPI follow-up

The previous worker and source were checkpointed in D:/APX-Native-Audio-Checkpoint before the change. This build keeps the encoder fixed at 1920 × 1080. It recreates the WGC pool and GPU conversion resources when the source resizes. The pool gets up to three attempts. A static or minimized window holds the last captured GPU frame. When the source closes, the worker finalizes available video and audio and reports the interruption. No unrelated source is substituted.

WASAPI captures the default playback and microphone endpoints as logically separate inputs. The worker accepts stable endpoint IDs via APX_NATIVE_SYSTEM_DEVICE and APX_NATIVE_MIC_DEVICE. A two-second per-input buffer maps WASAPI QPC timestamps onto the recording clock, with bounded per-packet clock correction and a 120 ms submission cushion. The Windows shared-mode audio engine performs format conversion. The writer creates a full playback mix followed by independent endpoint AAC tracks. An endpoint read failure inserts silence and attempts to reopen it up to three times. This recovery path needs unplug testing. The microphone is opt-in.

The worker still stages an ordinary MP4. A recoverable source shutdown can be finalized and verified. A process crash during MP4 writing can leave an incomplete staging file. MKV output is stream-copied after a successful MP4 finalization. The MKV route labels the playback mix and isolated tracks and makes the mix the default. The final publication refuses to replace an existing file.

### Windows validation

- 21.739-second fixture recording at 1920 × 1080 with 916 video frames. The source experienced repeated resizing, an unchanged image, minimize/restore and termination. The worker held 63 frames and reported four pool resizes. FFmpeg decoded after seeking to four seconds.
- Playback mix, system loopback and the Windows default microphone each decoded as AAC and reported 21.739 seconds. System audio peaked at −39.1 dBFS and the microphone track at −53.3 dBFS. Decoded track hashes confirmed the microphone track differed from the system track.
- A separate Electron IPC test produced a 4.672-second MKV with the three titled AAC tracks and verified the mix was the only default audio track.
- System tone and visual flash onsets in the longer fixture differed by 22, 5 and 8 milliseconds. This measures system loopback relative to video across the fixture.
- The fixture averaged 42.1 encoded frames per second at a 60 fps cap. This validates continuity with a controlled window. Fullscreen gameplay, sustained 60 fps, long-term drift and equivalent OBS results remain unverified.
- All 57 TypeScript regression tests passed. The production renderer and desktop TypeScript built. Lint exited successfully with warnings.

### Reproduce

Build the worker with scripts/build-studio-capture-probe.ps1. Set APX_STUDIO_FFMPEG and APX_STUDIO_FFPROBE to locally installed tools. On a visible Windows desktop, run node_modules/electron/dist/electron.exe scripts/validate-studio-native-recording.cjs. The default fixture records a brief test tone via the system playback endpoint. Set APX_NATIVE_TEST_AUDIO=system+mic to include the default microphone, APX_NATIVE_TEST_CLOSE=1 to exercise source termination, and APX_NATIVE_TEST_EXTRA_MS to add time. The fixture saves to an isolated test folder and prints the output path.

The installed Studio controls continue to use Chromium. Before enabling native capture for players, validate actual game-window and display selection, device changes, long-running A/V sync and frame delivery, and add crash-resilient muxing. Replay, simultaneous video sources, independent routing controls, Editor track ingestion, live telemetry and Studio Guard integration remain outstanding.

## Studio integration and release validation

In the Windows development build, open Studio settings and select **Native — Experimental** under **Recording engine**. The option requires an absolute path to the compiled worker in APX_STUDIO_NATIVE_RECORDING_WORKER and local FFmpeg and FFprobe paths. Automatic and Compatibility both continue using the Chromium recorder. The native selection persists in desktop Studio settings. Native settings cannot be changed during an active native session. The feature is available through the normal Capture controls in all three foundations.

In Capture, choose an open window, set Native audio, and press Start recording. Choose a new MP4 filename before the worker starts. A Windows save dialog makes the output destination explicit. Stop verifies H.264 metadata and decodes a frame, then registers a local media reference in Library. Use Open in editor and create a project to edit the clip. The development UI offers window capture only. Compatibility remains the choice for live preview, webcam/display capture, per-input controls, replay, highlights and pause.

The worker reports initialization, window transitions and audio interruption/reconnect events. The timer starts with the worker's first submitted frame. Audio endpoints chosen as the default are pinned by stable Windows endpoint ID for that session, so recovery does not select another default endpoint. Actual encoder name, queue depth, GPU utilization and detailed live counters are not exposed in Studio.

The journal records the planned destination. The worker writes a completion marker after publishing its verified MP4. On restart, Studio can revalidate and register marked files that it did not index before shutdown. Unfinished recordings without this marker are flagged and their staging files are preserved. Hard termination during ordinary MP4 writing can leave an unrecoverable file. An incremental crash-resilient muxer remains a production gate.

### Physical and long-session procedure

1. Launch the development build with the configured worker and tools. Confirm Automatic uses Compatibility. Switch explicitly to Native, choose a game window, opt into system and microphone audio, and capture the same scene with OBS using H.264, 1080p, a 60 fps target and comparable bitrate and audio routing.
2. Log game frame times and 1% lows, APX worker CPU and memory, GPU VideoEncode counters and capture statistics throughout the session. Use FFprobe packet timestamps and frames to calculate delivered FPS and gaps. Compare repeated frames against the visual reference and check file integrity after seeking. Run both Rainbow Six Siege and Call of Duty in borderless and supported fullscreen modes. Alt-tab, change resolution, minimize APX and switch workspaces while recording. Use normal Windows capture APIs through Studio.
3. Run separate 15-minute, 30-minute, one-hour, three-hour and six-hour sessions. Generate a synchronized tone and screen flash at the start, midpoint and end using a test scene. Measure the frame and waveform onsets in each resulting file. Record absolute A/V offset and drift, track durations and memory. Use the same capture source and audio endpoint throughout the drift tests. The target is within 50 ms.
4. Run separate physical device tests. Record both audio endpoints, disconnect and reconnect the selected microphone, then change the OS default. Verify the original endpoint remains pinned and the unaffected track continues. Repeat with supported video devices after native webcam capture is available.
5. Use a dedicated output folder and disposable source window. Test ending the source, closing APX, terminating only the test worker, and filling a disposable volume. Reopen Studio and audit its journal, staging files and Library. Confirm verified completed segments are discoverable and unfinished footage is clearly flagged. Keep the original files.

Do not promote Native to Automatic until the extended measurements, crash recovery, physical device behavior and matched gameplay benchmarks pass.

### Integration checks on Windows

- The isolated Electron UI run selected Native through Studio settings, selected a separate animated fixture window, started through Capture, checked the active timer while viewing Library, stopped in Capture, opened the verified file from Library, and created a project that rendered the Editor timeline. Automatic resolved to Chromium before the switch. The first run produced a 2.817-second 1080p MP4.
- The same UI flow with system audio enabled produced a 2.837-second 1080p MP4 with audio. Earlier worker-level WASAPI tests covered independently captured microphone audio and A/V fixture cues.
- An interrupted fixture with a verified file and no Library index was reopened in a new Electron process. Studio registered its 2.583-second MP4 as Interrupted, and the original file hash matched.
- The Windows worker compiled, the production renderer built, desktop TypeScript passed and all 57 regression tests passed.
- Hard worker termination during active muxing, disk-write failure, physical device recovery, the full long-session matrix, sustained 60 fps in gameplay, exact encoder identity and matched OBS results still need verification. Native remains experimental.

## Native capture capability expansion

Native remains a Windows development option in **Studio → Settings → Recording engine**. Automatic and Compatibility use Chromium. Rebuild the worker with `scripts/build-studio-capture-probe.ps1`. Set `APX_STUDIO_NATIVE_RECORDING_WORKER`, `APX_STUDIO_FFMPEG`, and `APX_STUDIO_FFPROBE` to absolute executable paths before starting APX Desktop.

With a source selected, Studio uses a capture-only WGC worker for the idle preview. It sends downscaled frames at up to four fps and releases the source when hidden or requests stop. The recording worker supplies the preview during capture. After finalization, the idle preview resumes for the same source without reopening the picker. The Windows workspace fixture verifies that frames keep changing after Stop.

| Capability | Behavior |
| --- | --- |
| Recording and recovery | Media Foundation writes fragmented H.264 MP4 with AAC. On worker exit or Studio restart, Studio checks the journal, removes an incomplete trailing fragment, seeks and decodes before publishing the recoverable recording to Library. The optional standard MP4 conversion copies compressed streams. If remuxing fails, Studio attempts to publish the verified fragmented file. |
| Storage | The worker checks for 128 MiB of free space at startup and during capture. It also reserves room to finalize below FAT32's 4 GiB limit. The journal retains unpublished footage if publication fails. |
| Display and window capture | The picker lists individual attached monitors with their resolution and reported refresh rate, plus windows supported by Windows Graphics Capture. On monitor removal, Studio holds the last frame while trying to reopen the same monitor for up to eight seconds. Otherwise it finalizes the available recording as interrupted. |
| Preview | During capture, the worker downsizes the encoder's NV12 surface on the GPU. A short-lived binary frame transfers the 320 × 180 or 160 × 90 preview at up to four frames per second. The request expires when Capture is hidden, the app is minimized, or preview is disabled. Both settings preserve 1080p recording output. |
| Controls | Pause stops video and audio submission. Resume rebases both to the worker's media clock and excludes audio-device restart time. Each video sample covers the interval to its successor so scheduling gaps preserve A/V timing. Highlights use the worker clock, survive publication and are available in the Editor. |
| Replay | Enable replay in Capture before recording and choose a duration from 15 seconds through 10 minutes. A segmenter copies the active encoder's compressed stream into a rolling disk buffer. Save Replay and **Ctrl+Shift+F10** copy completed segments while recording continues. The clip can differ by a segment from the configured duration. |
| Audio and telemetry | WASAPI records a playback mix and independent tracks for enabled endpoints. An interrupted input contributes silence while WASAPI retries the pinned endpoint. Studio shows encoder output, repeated frames, pool drops, queue size and hardware status when reported by the initialized transform. |

Compatibility is available for webcam scenes, preview before recording and replay without a full recording. Native retains fixed 1080p H.264 output with a 60 fps cap.

### Validation and release gates

- The 39 original Studio tests and three new fragment and replay tests passed. The Windows worker, renderer build and desktop TypeScript check passed.
- Windows fixtures killed the active worker and recovered 4.523 seconds of seekable MP4 with system and microphone tracks. Recovery also passed at startup without the original Electron recording session. Lossless standard MP4 remux, both preview sizes, highlight persistence and replay saves while recording were exercised. A four-second replay setting yielded 4.029 seconds from window capture and 4.012 seconds from display capture. Pause and resume left audio and video track lengths within 12 ms for the window and 4 ms for the display. The initialized Media Foundation transform reported hardware encoding on the RTX 5060.
- The workspace fixture switched through Simple, Custom and Advanced, recorded through Capture, and decoded the fragmented MP4 in Editor after opening it from Library.
- The available monitor was detected at 1920 × 1080 and 240 Hz and successfully recorded. A second physical monitor and physical disconnect/reconnect still need validation.
- A 42.453-second window recording contained 2,547 H.264 frames and three independently decoded AAC tracks of matching length. The HyperX QuadCast 2 peaked at −21.1 dBFS. System-audio/visual cue offsets across the run were 17, 26, 13 and 23 ms. An attempted 15-minute run ended when the source closed, and the resulting 53.867 seconds decoded successfully. Long-session drift remains unmeasured.
- Physical microphone unplug/replug, disk-full behavior during active writes, sustained 60 fps gameplay, extended synchronization and matched OBS benchmarks remain release gates.

Run the Windows tests from a visible desktop with Electron and the worker/tools configured. `scripts/validate-studio-native-workspace.cjs` exercises Capture, Library and Editor. `scripts/validate-studio-native-recovery.cjs` exercises worker termination, replay, pause and remux. Set `APX_NATIVE_TEST_DISPLAY=1` to select a monitor and `APX_NATIVE_TEST_REPLAY=1` to exercise the rolling buffer. The original `scripts/validate-studio-native-recording.cjs` fixture exercises WASAPI signals, resize and minimization and can run longer with `APX_NATIVE_TEST_EXTRA_MS`.
