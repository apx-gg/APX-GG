# Studio editor overhaul

## Existing implementation

Studio keeps one editor mounted across workspace navigation. The project model stores source references, track metadata, edit ranges, links, and export options. IndexedDB provides project persistence. Electron serves registered local media by byte range. The timeline already virtualizes clip presentation, coalesces pointer motion, and separates temporary drag styling from persisted edits. The compositor uses a canvas with browser media elements for preview. The existing exporter renders in real time using canvas capture, Web Audio and MediaRecorder.

Focus mode and Always Visible navigation share the same editor instance. The existing Studio tabs and APX glass surfaces were retained. Before this pass the timeline was nested inside the preview column. On small windows the two panels could leave too little room for preview controls. The production recording architecture is documented separately in [Studio native capture engineering](studio-native-capture.md).

## Workspace layout

Media, preview, and inspector occupy the upper grid. The timeline is a sibling of that grid and spans the full editor width. The default timeline takes 34% of editor height. Existing saved sizes continue to apply, within limits based on the available height. The media and inspector default to 250 and 300 pixels, and the inspector retains a 220-pixel minimum when expanded. Small windows use the existing panel overlays.

The requested editing changes preserve the single editor and project format. A highlighted Follow mouse control follows the pointer while paused. Left clicks seek and pin the playhead with playback paused. During decoding, the canvas retains the last presented frame. New timeline insertions have a linked audio clip where the source carries audio. A partial video overlap crossfades in preview and export. The MP4 path writes H.264 and Opus where supported. WebM stays available. Local imports reuse existing source registrations and reject repeat imports of the same file into the same project or Library.

## Verification

| Electron viewport | Focus timeline width | Always Visible timeline width | Timeline height |
| --- | --- | --- | --- |
| 1280 × 720 | 1270 px | 1210 px | 218 px |
| 1920 × 1080 | 1910 px | 1850 px | 340 px |
| 2560 × 1440 | 2550 px | 2490 px | 463 px |

The timeline equaled the editor width in all six checks. The inspector measured 298 inner pixels, and the app had no horizontal page overflow. The route fixture also verified switching navigation modes during 1440p playback without remounting the editor.

The interaction fixture verified pinning, pausing, resuming hover, and retaining the decoded frame during a pending seek. In a three-second red-to-blue sequence, the midpoint measured RGB 127/0/128 in preview and 131/0/122 after decoding the MP4 export. FFprobe identified H.264 video, Opus audio, and a 3.059-second container duration. Direct AAC encoding was rejected by the local Electron encoder despite its type-support probe advertising it. Opus in MP4 can have narrower player compatibility than AAC in MP4.

The export dialog was also tested with a picker that returns a file handle whose write request is denied. Studio validated the resulting MP4 and handed it to the download flow. Cancelling the picker produced no download.

The native diagnostic successfully acquired a GPU desktop texture and activated the installed NVIDIA hardware transforms. It is separate from the recording button. Playback frame timing under sustained gameplay load, long exports, independently captured audio channels, and a full application or recording regression matrix remain unmeasured.

## Files in this pass

- Editor layout, controls, model, rendering, storage and export: `src/studio/StudioVideoEditor.tsx`, `StudioWorkspace.tsx`, `editorModel.ts`, `editorTypes.ts`, `editorRender.ts`, `editorExport.ts`, `editorStore.ts`, and `src/index.css`.
- Import and media metadata: `electron/studio/StudioLocalMedia.ts`, `src/platform/desktop.ts`, `src/studio/desktopRecorder.ts`, and `src/studio/types.ts`.
- Model coverage: `tests/studio-editor-model.test.ts`.
- Native audit and probe: `docs/studio-native-capture.md`, `windows/capture/StudioCaptureProbe.cpp`, and `scripts/build-studio-capture-probe.ps1`.

## Remaining editor phases

Workspace proportions are the first validated phase. Layout presets, track-height persistence, media-bin virtualization, full track management, broader transition controls, inspector refinement, Quick Edit, highlight editing, and the export completion experience remain open. Separate game, microphone, and voice tracks require media that actually contains those channels and a pipeline that can read them individually. Native capture integration is deferred until after the editor work.
