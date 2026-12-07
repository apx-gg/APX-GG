# APX native recording engine checkpoint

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
