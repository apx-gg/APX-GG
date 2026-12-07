# Studio export baseline

Studio's editor export uses Chromium MediaRecorder. It draws into a separate
Canvas 2D context and manually requests capture frames. It plays and seeks detached
media elements at edit points, uses Web Audio to mix their audio, and advances the
export using a wall clock and frame timer. Preview and export share the timeline
compositor for position, scaling, text and transitions. Video crosses the
media-element, canvas and encoder interfaces. The number and location of
underlying pixel copies have not been measured.

The editor exposes H.264/Opus MP4 and VP8 or VP9/Opus WebM subject to Chromium
capability detection. Hardware encoder and decoder use were not verified for
this baseline. The wall-clock loop constrains throughput even when encoding has
spare capacity. The editor's use of Opus inside MP4 also presents a compatibility
risk for Windows players.

## Baseline measurement

On the Ryzen 7 5800X / RTX 5060 Windows test machine, an isolated Electron
renderer called `renderEditorExport` on a 30-second single-clip 1920×1080
timeline at a requested 60 fps and 8 Mbps. The source was a looped H.264/AAC
fixture with variable frame timing. Encoding and chunk collection took 30.321 s
(0.989× real time), excluding the subsequent transfer to the benchmark host.
FFprobe measured 30.024 s of output, 1,742 video packets (~58 packets/s of
processing time), and 58,656,500 bytes. Output was H.264/Opus.

This run did not measure CPU/GPU utilization, peak memory, A/V sync, or
perceptual quality. It establishes a wall-clock baseline for this workload.

## Unattended export update

Studio uses a native folder picker and previews the resolved output path before
starting the render. The desktop process checks available storage against the
size estimate, then opens a temporary file in the selected folder. Studio
reopens the sealed file, checks duration and resolution, and decodes samples
near the start and end before publishing it. Cancellation or validation failure
discards the temporary file. A forced termination may leave a recoverable
`.partial` file. Keeping both requires filesystem support for hard links.

The default collision policy increments the filename. Explicit replacement is
available for unchanged exports verified in the current session, provided
Studio has no source registration for the file. Destination preferences stay
local to the desktop app.

The isolated Electron benchmark repeated the 30-second MP4 workload with the
new temporary file and verified publish path. Rendering took 30.263 s, and
elapsed time including verification and publication was 30.373 s. FFprobe
decoded 1,752 video frames and reported a duration of 30.021 s. The render-time
difference from the baseline was 0.058 s. This does not establish a speedup.
The renderer still runs against a wall clock and uses H.264/Opus for MP4.

An isolated editor smoke test used the Electron preload, file-writing code and
media protocol with a stubbed folder picker. It verified a canceled folder
pick, destination preview, saved preferences, filename increment and a
3-second WebM export finishing while the window was minimized. FFprobe
decoded 90 video frames and an Opus stream, and the existing duplicate file
retained its original contents.

## Windows offline export diagnostic

`StudioCaptureProbe.exe --offline-export <source.mp4> <new-file.mp4>` is a
standalone diagnostic for a whole H.264 clip with optional AAC audio. It uses
source timestamps instead of waiting for playback, rejects video samples that
are not NV12 surfaces on the shared D3D11 device, and passes compressed AAC
through to the MP4 writer. It opens the destination exclusively and removes a
failed output.

On the same 30-second source fixture the diagnostic took **8.617 seconds**
(about 3.5× real time). FFprobe decoded all 1,537 input video frames from the
output at 1920×1080, and the encoded audio payload hashes matched. GPU surface
use was verified on every decoded frame. The encoder's hardware backend was
not independently verified for this run.

The native file did not pass parity checks. The fixture begins with a negative
AAC timestamp. Media Foundation shifted the audio timestamps by about 881 ms
and produced a 30.885-second file. FFprobe also reported unspecified color
space and range on its video stream. The diagnostic does not process timeline
edits, and Studio does not route projects through it.

## Original quality and gameplay presets

Original quality is an explicit choice for eligible whole, unedited videos with
unchanged linked audio, source dimensions and the original container. It streams
the source through the existing temporary-file and verification flow. Because it
preserves the encoded file, the source controls the frame rate, codecs and quality.

In an isolated Electron run, the same 30-second, 25,321,716-byte MP4 took 0.159 s
to copy and 0.308 s including verification and publication. Source and output
SHA-256 hashes matched. This timing measures a byte copy and excludes edit
rendering.

At 1080p60 the requested Balanced and High video bitrates are now 20 and 32 Mbps.
The targets scale with pixel count and frame rate. An isolated 5-second 1440p60
High MP4 test took 5.219 s to render and 5.314 s through verified publication.
FFprobe decoded its 272 video frames (53.9 fps on average) and measured 17.85
Mbps of video against a requested 56.89 Mbps. Chromium controls actual output
bitrate and frame pacing. Perceptual quality and consistent 60 fps are not
established by this run.

A second native diagnostic run showed the AAC timeline had already shifted at
the Media Foundation source reader, before encoding or muxing. Adding the source
video type metadata to the encoder negotiation did not restore the output
container's reported color metadata.

## Offline cuts and container integrity

The desktop app can use a locally supplied FFmpeg and FFprobe via absolute
`APX_STUDIO_FFMPEG` and `APX_STUDIO_FFPROBE` paths. FFprobe can also sit beside
FFmpeg. APX does not bundle these binaries. Matching local H.264/AAC CFR
BT.709 sources with consecutive, frame-aligned cuts and unchanged linked audio
can use the offline path. Overlay, scaling, gap, transition and independent
audio projects use the existing compositor. The offline engine probes the
available H.264 encoders by actually encoding frames. Its progress comes from
FFmpeg frame counts and elapsed time.

With FFmpeg configured, the offline muxer produces a seekable standard MP4.
For timelines rendered by the existing MediaRecorder path, finalization copies
the encoded H.264 packets and converts the mixed Opus track to AAC. FFprobe
checks the result, and Studio reopens it and seeks near the end before
publishing. The old and remuxed video packet hashes matched in the 30-second
test. The compatible output contained H.264/AAC and measured 30.030 seconds.

New MediaRecorder WebM exports retain the timeline duration and add a SeekHead
and Cues over actual video keyframes. Studio closes the Segment and Cluster
sizes and checks timestamp ordering and the final video timestamp before
publishing. These changes apply to newly rendered files. Original quality
exports preserve the source file as-is.

### Tests on the Windows RTX 5060 machine

| Workload | Previous render and verification | Offline render and verification |
| --- | ---: | ---: |
| 30-second 720p60 synthetic three-cut project | 30.264 s | 2.709 s |
| 90-second 720p60 synthetic three-cut project | Not measured | 7.591 s |

Tests used the same synthetic footage and bitrate target for the 30-second
comparison. The audio codecs and encoder implementations differed. These
low-motion tests do not establish speeds or visual quality for real gameplay.
The available FFmpeg build failed its NVIDIA probe, so both offline MP4 timings
used libx264. Hardware decoding, CPU/GPU utilization, memory, longer VODs and
offline rendering of effects remain unverified.

The 90-second MP4 contained 5,400 H.264 video frames and 90.000-second
FFprobe duration. Sampled red/blue cuts and 440/880 Hz tones matched before
and after each boundary. APX's Electron playback reported 90 seconds, with
decoded frames on both sides of the cuts and at 89.5 seconds. Windows Media
Player 12 reported 90.022 seconds and played after seeking to 89.69 seconds.
VLC 3.0.24's playback engine with dummy audio/video outputs reported 90.022
seconds, and its position advanced after seeking near the end. VLC also
reported three seconds and sought in the new indexed WebM. FFprobe reported
three seconds and found a video keyframe on a near-end WebM seek. Indexed
WebM playback was not verified in Windows Media Player.

## OBS MKV recordings

The first offline implementation rejected MKV files regardless of codec. The
local project used OBS MKV recordings with H.264, stereo AAC, progressive
1080p60 and limited-range BT.709. The updated planner admits that combination,
including embedded unmuted audio, and the source probe tolerates ordinary AAC
priming. Input seeks use the media timestamps. Output is still verified for
duration, codec and exact frame count. Other timeline features can still
require the real-time compositor.

A two-cut 12-second sample from two of the local OBS recordings took 5.653 s
to encode and 7.896 s including encoder selection, source checks and FFprobe
verification. Output was 28,503,119 bytes with 720 frames at 1920×1080 and
60 fps. The test used libx264 at a requested 20 Mbps and did not modify either
recording. This measures the trimmed sample and does not establish the export
time of the full project.

## Offline compositing for edited timelines

The regular exporter still generates frames by playing detached HTML media
elements, using Canvas capture, mixing Web Audio in real time, and waiting
against a wall clock. Its frame generator does not use requestAnimationFrame.
This scheduling caps export speed regardless of encoder capability.

The edited offline path compiles a frame-indexed FFmpeg filter graph. It seeks
and trims source clips, handles consecutive two-clip crossfades, supports
contain and centered cover at a different aspect ratio, mixes linked and
independent audio using sample-indexed trim and delay, and supports volume
and linear fades. For eligible titles, Studio paints transparent PNG artwork
with the same title-drawing function as preview. FFmpeg composites the artwork
at the selected frame range, with linear opacity fades when selected.
An unsupported edit or source configuration can still use the preview-matched
renderer. Native exports use the destination-first and verified-publish flow.

These cases are limited to supported local H.264/AAC SDR source video and
compatible local audio. The offline graph currently requires consecutive
video clips, with overlaps of at most two clips. Arbitrary clip transforms,
nonlinear fades, animated or image media, unsupported source codecs and
overlapping independent audio clips on the same track can still fall back.
Frame processing and compositing ran on the CPU in these tests. The current
FFmpeg installation exposes hardware API names, but its NVIDIA encode
capability probe fails and the available build lacks the CUDA compositor
filters. Hardware pipeline performance is unverified.

| 720p60 synthetic workload | MediaRecorder | Offline | Output frames |
| --- | ---: | ---: | ---: |
| 90 s with crossfades | Not measured | 15.56 s | 5,400 |
| 90 s with the same crossfades, title artwork and music | 90.22 s | 15.72 s | 5,400 |
| 5 min with crossfades, title and music | Not measured | 34.62 s | 18,000 |
| 30 min with crossfades, title and music | Not measured | 171.81 s | 108,000 |

Offline table timings cover the filter graph, encoding, MP4 finalization and
FFprobe verification. The source files and title artwork were already
prepared. A separate unmodified 90-second, 1.25 MB fixture copied and published
in 0.025 seconds with matching file hashes. This is a copy-path measurement
on a small file.

The 90-second comparison used the same source fixture and bitrate target.
MediaRecorder encoded Opus audio and produced 90.082 seconds of video at
roughly 58.5 fps. The offline H.264/AAC file was exactly 90.000 seconds at
60 fps. Sampled blend colors, title pixels and the intended tone tracks
matched the edit. Near a sampled crossfade midpoint the original and offline
RGB samples were [133, 20, 120] and [136, 18, 130]. That difference reflects
timestamp, compositor and encoder differences. The benchmark does not
establish equivalent perceptual quality for gameplay. A separate 90-second
offline run sampled 57.36 CPU-seconds and 341 MiB peak working set for the
FFmpeg process. Those samples do not measure decoder or GPU engine utilization.

An isolated Electron run using the real Studio UI, preload, IPC handlers,
source registration, verified file publication and a stubbed destination
dialog finished a 12-second crossfade, title and music project in 7.6 seconds
and reopened it before reporting completion. A square-output test also
verified 720 frames with linear title and video fades.

### Stage profiling on two real OBS cuts

The 12-second 1080p60 cut used independent stage runs to isolate the
bottleneck. Source inspection took 0.097 s, the multi-encoder capability
probe 1.921 s, packet demux 0.286 s, and demux plus decode 1.680 s. Decode
and timeline filters with null output took 1.546 s in a separate process;
adding H.264/AAC encoding took 4.834 s. The equivalent regular MP4 render
and mux took 4.961 s, plus 0.057 s for FFprobe. These timings overlap
pipeline stages and vary with caching and process startup, so their
differences are diagnostic estimates.

The local CUDA decoder produced GPU frames in a hardware smoke test. On the
OBS sample, decoding with CUDA then downloading for the CPU filter graph
took 1.313 s, while repeated software decode and filtering took 1.338–1.512
s. That did not establish a sufficient benefit to enable the extra transfer
by default. A GPU-resident pipeline would need compatible GPU filters and
an encoder that succeeds with the driver. The installed FFmpeg build failed
the NVENC test. [NVIDIA GPU-resident FFmpeg guidance](https://docs.nvidia.com/video-technologies/video-codec-sdk/13.1/ffmpeg-with-nvidia-gpu/index.html)

## Follow-up on the local 1:38.9 gameplay project

All three timeline clips referenced an older IndexedDB import. The corresponding
registered OBS recording was already present, and the two complete files had
identical SHA-256 hashes. Studio now verifies and caches that match for the
offline renderer while preserving the existing import and project clip IDs.
The planner also accepts a fade that starts after its clip's crossfade ends.

A newer local FFmpeg build passed the NVIDIA encoder capability probe. The
complete project exported and published in **53.73 seconds** using
`h264_nvenc` at the existing High preset. FFprobe verified 98.900 seconds
of H.264/AAC, 5,934 frames, and 1920×1080 at 60 fps. Video and audio decoded
after seeks to 5, 39, 81.5, and 98.4 seconds. The timing excludes the
one-time source identity check. This run used CPU decoding and compositing.

The local destination was FAT32. Studio successfully published the verified
MP4 using a same-directory Windows move that refuses to replace a file.
The offline muxer reserved the front MP4 index before writing media.

### GPU frame path on the same project

| 98.9-second project, 1080p60 High | Time to verified publication |
| --- | ---: |
| CPU decode and composition, NVENC encode | 53.73 s |
| CUDA decode, CPU readback of every frame, NVENC encode | 44.23 s |
| CUDA decode, GPU-resident unchanged spans, NVENC encode | 18.95 s |

The middle row produced a byte-identical MP4 to the first. The last row
uses CUDA frames directly for unchanged spans, with transfers to the CPU
for fades and short crossfades. Its crossfade updates the normal blend
opacity once per output frame. The older expression evaluated that
weight for every pixel. An FFmpeg xfade variant was also tested and
rejected because its full-project result took 52.03 seconds.

All variants retained 5,934 frames, 98.900 seconds, 1920×1080 at 60 fps,
the existing High bitrate target, and AAC audio. The accelerated export
decoded after a seek near the end and its audio packet hash matched the
prior file. Sampled video similarity ranged from 0.988 to 0.996 SSIM in
the tested windows. The new video is not byte-identical. CapCut was
not run for comparison.

The new GPU-resident path requires successful CUDA/NVENC probes and
matching source and output dimensions. It currently supports eligible
cuts, linear video fades and short crossfades. Titles, scaling, and
longer crossfades can still use the offline CPU compositor, with CUDA
decoding if available.
