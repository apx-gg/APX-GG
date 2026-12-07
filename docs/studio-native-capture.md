# Studio native capture engineering

## Baseline audit

The shipping capture path starts in Electron's `ScreenCaptureManager`. The chooser validates the selected Chromium desktop source and passes it to `getDisplayMedia`. The Studio renderer owns the resulting media tracks, applies resolution and frame-rate constraints, and starts Chromium `MediaRecorder`. Chromium advertises WebM H.264, VP8 and VP9 combinations with Opus. The Electron GPU feature flag indicates browser encoding availability. Neither that flag nor MIME negotiation identifies the encoder used by an individual recording.

`desktopRecorder.ts` takes the supplied capture audio tracks through Web Audio gain and metering into one recording stream. The recorder supplies the stream's A/V timestamps. There is no WASAPI device ownership, independent track muxing, drift measurement, or independent APX voice capture. A module-level capture session keeps recording across Studio and route changes within the same renderer. Hidden capture preview UI unmounts independently of recording.

Recorder chunks and metadata live in IndexedDB. Writes serialize through a promise chain. Playback and downloads materialize a Blob from chunks. Replay selects recent chunks by wall-clock arrival and copies the selected data into a new catalog record. Replay does not select an encoded keyframe boundary. Highlight markers write immediately to recording metadata and use elapsed wall time adjusted for pause duration, with a separate monotonic event timestamp. The host scans a local recordings directory, but the Chromium recorder writes to the browser profile's storage. The separate local-media protocol serves registered sources to the editor by byte range.

The baseline intentionally has no inferred GPU-copy counts. Chromium's chosen capture and encoder backends, renderer process traffic, real codec acceleration, output A/V drift, storage endurance, and performance under gameplay load require measurement. The capture preview uses the selected stream, while editor previews and exports are separate browser rendering paths. The repository has no integrated native recording or encoder dependency.

The development machine reports a Ryzen 7 5800X, a GeForce RTX 5060 with driver 617.14 and 8,151 MiB of reported video memory, and a 1920 × 1080 display at 240 Hz. These are inventory results, not performance measurements.

## Native implementation boundary

Windows experiments are standalone C++ binaries using the Windows SDK and installed GPU drivers. The production recording button remains on its existing path until a native session can be selected, started, stopped, and finalized reliably with audio. No preview frames travel through Electron IPC in the native experiments.

Relevant platform references are [Desktop Duplication](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/desktop-dup-api), [Media Foundation hardware-transform enumeration](https://learn.microsoft.com/en-us/windows/win32/api/mfapi/nf-mfapi-mftenumex), and [Direct3D 11-aware transforms](https://learn.microsoft.com/en-us/windows/win32/medfound/mf-sa-d3d11-aware).

## Probe results

Build with `scripts/build-studio-capture-probe.ps1` using Visual Studio's x64 C++ desktop tools and the Windows SDK. The probe uses the Windows-provided DXGI, D3D11, and Media Foundation libraries. It adds no redistributable codec dependency.

| Command | Observed on RTX 5060 |
| --- | --- |
| `StudioCaptureProbe.exe --encoders` | NVIDIA H.264, HEVC, and AV1 hardware MFTs enumerated and activated successfully. All three reported D3D11-aware attributes. |
| `StudioCaptureProbe.exe --display-frame` | Acquired a 1920 × 1080 DXGI desktop texture on the NVIDIA adapter. The probe did not map the texture to CPU memory or save a frame. |
| `StudioCaptureProbe.exe --encode-test <new-file.mp4>` | Generated an immutable BGRA test texture, converted it to NV12 with the D3D11 video processor, and submitted 300 GPU-backed samples to Media Foundation. NVIDIA reported an H.264 encode session tied to the probe PID. FFprobe decoded 300 frames at 1920 × 1080 and 60 FPS. The file was 62,523 bytes and exactly five seconds long. |

The encode test verifies hardware encoding on this NVIDIA machine using a static synthetic texture. It performs no caller-side CPU mapping of the raw frame. Driver-internal copies were not measured. The encode test's inputs are separate from the DXGI capture probe and contain no audio. This does not establish game capture throughput, A/V sync, or recording stability. Studio still uses its existing recorder. A continuous capture-to-encoder frame pool, audio, replay, recovery, integration, and gameplay benchmarks remain open.

One observed hardware encode run submitted a five-second sequence in 4,995 ms, with a 44 µs maximum measured `WriteSample` call. That call measures submission time, not encoder latency. This is a synthetic smoke test, not a gameplay performance baseline.

To repeat on NVIDIA, start `--encode-test` with a new output path, run `nvidia-smi encodersessions` while it is running, and match the reported encoder PID with the probe PID. Then run `ffprobe -v error -count_frames -show_entries stream=codec_name,width,height,avg_frame_rate,nb_read_frames,duration <file.mp4>`. The test refuses to replace an existing file. No FFmpeg library is linked or distributed by the probe. FFprobe is an independent verification tool.

## Gameplay benchmark protocol

Record the Windows build, driver, game build, graphics preset, display mode, power profile, destination drive, capture source, codec, bitrate or quality preset, frame rate, resolution, and audio configuration. Warm the game before measuring. Use the same repeatable scene for the no-recording baseline and every recorder configuration. Run each case at least three times and vary the order.

Compare no recording, OBS, Medal, APX, APX with replay, and APX with preview on and off. Collect PresentMon frame times, process CPU and memory, GPU video-engine utilization, file size, delivered frame cadence, and disk throughput. Use a synced flash and audio pulse to measure A/V offset at the beginning and end. Report median results and run-to-run variation, including average FPS, 1% lows, frame-time percentiles, and encoder stability. No gameplay, competitor, or six-hour endurance results have been collected.

## Recording Booth audit before Phase 1

| Component | Present behavior |
| --- | --- |
| Capture source | Electron validates the explicit desktop source selection. Chromium owns window and display capture. The console DXGI test acquires a display texture but has no recording session. |
| Recording engine | Renderer MediaRecorder, Web Audio and IndexedDB are in use. Renderer modules persist while routing. The native encoder and desktop acquisition tests are separate. |
| Audio mixer | Chromium-provided tracks, gain, mute and meters. No independently acquired WASAPI streams or verified multitrack muxing. |
| Hardware recommendations | Recording profiles estimate an output configuration from detected capabilities and the selected performance preference. This does not identify the active Chromium encoder. |
| Replay and markers | A rolling browser chunk buffer and persisted manual, recording-relative markers are available. Native packet indexing and audio-clock verification are pending. |
| Workspace | Capture, Library and Editor share the routed Studio shell. Focus navigation keeps the Studio component mounted. Existing foundations and capture controls remain in use. |
| Library and editor | Existing local recordings and ranged registered media are available. Editor projects, offline export paths and the source registry can be reused when a native worker can return verified completed files. |

Phase 1 first checks a continuous Windows Graphics Capture session on a
window owned by the diagnostic itself. The test omits audio and selects no
player or third-party window. Production capture still requires explicit source
selection, authoritative worker supervision and a safe handoff to Studio.

### Continuous capture proof

Run `StudioCaptureProbe.exe --window-encode-test <new-file.mp4>` to record
the diagnostic's own animated window for five seconds. Windows Graphics
Capture supplies BGRA D3D11 textures and monotonic timestamps. A D3D11 video
processor converts directly to NV12 in a Media Foundation sample pool capped
at 12 surfaces. The diagnostic requests a 60 fps output ceiling and counts
source frames, rate-limited frames and pool drops independently. This is a
video-only, noninteractive test, with no Electron frame transport.

On the Windows RTX 5060 machine, the process's Windows GPU VideoEncode counter
registered 6–7% during a capture. That run reported 279 acquired frames,
277 submitted frames, 2 rate-limited frames and no pool drops. A repeat
with the final file verification checks decoded all 279 frames in its
five-second 1920×1080 MP4, averaging 55.8 fps. The source was a 960×540
diagnostic window scaled on the GPU. FFmpeg decoded frames after a seek to
four seconds. The existing synthetic encoder test still produced 300
frames at 60 fps.

The diagnostic writes to a temporary sibling, finalizes the sink, reopens
the video, inspects codec, dimensions and duration, reads its first sample,
then publishes the file using a same-directory Windows move that refuses
to replace an existing destination. A collision test confirmed that an
existing output retained the same SHA-256 hash.

This validates a controlled Windows window through capture and hardware
encode. It does not establish sustained gameplay delivery at 60 fps.
Studio still needs a user-selected native source, a cancellable recording
worker, audio, recovery tests, and Library registration before this path can
replace the current recorder.

## Recording booth correction

Advanced and Custom put the live preview above the production docks, with
recording controls on its right. The existing APX theme supplies the glass
surfaces and accent. The dock widths, bottom row height, collapsed docks
and scene arrangements are stored locally. Simple shares the same recorder
and keeps the preview and essential controls.

The previous Capture interface had a placeholder scene and only considered
audio provided by the selected display source. Capture now persists
editable scenes and supports a display, window or webcam as the live video
input. Scene layers support text, visibility, locking, ordering, position,
scale, a symmetric crop and grayscale. The canvas compositor runs only
when a scene needs it. Switch the scene or input between recordings.
The Web Audio mixer accepts independently enabled microphone audio and
shared-source audio when available. It supplies measured levels, gain,
mute and conditional microphone monitoring. These inputs record to a
single mixed audio track. Studio stores recordings in the Library and
can write a finalized copy to a selected destination after capture.

The recording dock exposes start, stop, pause, resume, manual highlights
and replay where a usable segment exists. Save Replay is limited to the
initial segment because later Chromium chunks lack a standalone stream
header. The output inspector offers codec/container combinations supported
by MediaRecorder, plus resolution cap, target frame rate and video bitrate.
The status bar uses active format, recorded bytes, elapsed time, storage
and Electron process CPU readings.

Windows Electron smoke tests used synthetic video and microphone devices
with a composited scene. Pause, resume, highlight, early replay and full
recording with a destination copy completed. FFprobe identified 640 × 480
VP8 with Opus and a 3.301-second container duration. FFmpeg decoded after
a two-second seek but its output frame timebase reported a repeated DTS.
FFprobe showed no duplicate source video packet timestamp pairs. The
isolated UI test measured a 990 × 503 preview, a 252-pixel recording dock
and a 206-pixel bottom row at a 1280 × 850 window size. It verified that
Start was disabled with no source, keyboard resizing changed dock width,
and collapse updated local persistence. Both TypeScript checks, the
production renderer build and all 39 existing Studio tests passed.

The production recorder still uses Chromium. Native hardware encoding
remains a diagnostic, and Studio cannot report the active encoder,
GPU/encoder utilization or dropped capture frames. Independent process
audio, APX voice routing, isolated recording tracks, simultaneous video
inputs, active scene switching, continuous rolling replay and advanced
native encoder tuning remain open. Physical devices, sustained gameplay
and minimized long-running composited capture were outside this smoke test.
