# APX gaming overlay

The desktop overlay starts disabled. **Settings → Overlay** controls delivery, appearance, monitor placement and shortcuts. In passive mode a separate transparent Electron window opens for speaking activity or eligible notifications, hides when idle and releases its renderer after 15 seconds. Interactive placement uses the draggable header. When categories overlap, the highest-priority event positions the combined panel.

## Controls

- **Ctrl+Shift+F9** marks an active recording at its media clock. The booth uses the same marker service. Native confirmation follows the flushed journal write, and Compatibility confirmation follows an IndexedDB transaction with strict durability. Both can be customized without changing the Native replay shortcut.
- **Ctrl+Shift+F10** remains the Native replay shortcut for captures started with replay enabled. The optional **Ctrl+Shift+F8** shortcut starts or stops Native capture from a selected source and default folder. Configure those in Studio before using the shortcut. Native remains experimental.
- Studio Editor shows valid highlights on the timeline and identifies marks outside recovered media. Select a recording asset to seek, rename, delete or adjust a highlight. Names, deletions and ranges are project edits. Export opens a separate project containing the selected range. Selected ranges can also be appended as a montage.
- Do Not Disturb changes the delivery of interruptions while keeping messages, unread counts and presence behavior intact. Windows automatic mode recognizes a limited set of foreground game executable names through documented Win32 queries. It uses executable names and does not read game memory. Manual and timed DND are available in desktop and web settings.
- Recording safety warnings remain eligible during DND. Warnings are also saved on the device and available in Studio Guard and overlay history. If a critical event cannot use the overlay, APX attempts desktop notification or an in-app notice.
- The overlay requests capture exclusion through Electron. Compatibility can optionally draw active-speaker indicators into the video using its existing compositor. That layer contains only speaker indicators. Native can use capture exclusion, with direct speaker compositing still pending. The optional highlight sound defaults to off because system audio capture may record it.

## Windows evidence

- The desktop fixture used one physical display and synthetic windowed and borderless windows. It verified lazy opening, no overlay focus, a minimized main window, four visible speakers with overflow, delayed dismissal, reduced motion, critical warnings during DND, shortcut registration and replay conflict rejection, and renderer release after inactivity. A Windows keystroke invoked the global highlight handler while the synthetic game window retained focus.
- In the same setup, the desktop capture thumbnail recorded the overlay test color when content protection was disabled and excluded it with protection enabled. This covers that Windows capture path. External capture devices, other capture engines and exclusive fullscreen remain platform-dependent.
- Automatic Gaming DND recognized a synthetic foreground executable with a supported name, suppressed a message interruption, preserved speaker and recording eligibility, and restored delivery when the foreground fixture exited.
- Two 1.5-second samples measured 0.010–0.036% of one CPU core while visible and 0.015–0.016% while hidden, with approximately 122 MiB of renderer working set until idle release. Chromium's shared GPU process reported 0% on the sampled 3D counter in both states. These are synthetic idle/steady-state measurements. Gameplay and recording overhead need matched measurements.
- Native recovery testing verified a highlight accepted before worker termination, a valid journal marker on startup and an unavailable marker beyond recovered media. The same Windows suite also verified pause/resume, replay save during capture, and Capture → Library → Editor playback with audio and a highlight.

Run `node --experimental-strip-types --test tests/*.test.ts`, `npm run desktop:check` and `npm run build`. To repeat the overlay fixture, build the Windows caption helper with `node -e "import('./scripts/build-window-style.mjs').then(m=>m.buildWindowStyle())"` after the desktop output directory exists, then run `node_modules/electron/dist/electron.exe scripts/validate-gaming-overlay.cjs` on a visible desktop. For Native integration, use the recovery and workspace fixtures and worker/tool configuration in [the Native recording notes](studio-native-recording-implementation.md).

## Main files

| Area | Files |
| --- | --- |
| Desktop windowing, shortcuts, foreground detection | `electron/OverlayManager.ts`, `electron/main.ts`, `electron/preload.ts`, `windows/StyleMainWindow.cs` |
| Event queue, preferences, UI | `src/overlay/events.ts`, `src/overlay/types.ts`, `src/overlay/OverlayApp.tsx`, `src/overlay/overlay.css`, `src/components/OverlaySettingsPanel.tsx` |
| Voice and notification lifecycle | `src/components/DirectVoiceControl.tsx`, `src/context/NotificationCenterContext.tsx`, `src/hooks/useNotificationCenter.ts`, `src/layout/AppShell.tsx`, `src/platform/desktop.ts` |
| Capture, warning journal and highlight editing | `electron/studio/StudioNativeRecording.ts`, `src/studio/StudioWorkspace.tsx`, `src/studio/desktopRecorder.ts`, `src/studio/studioCaptureComposition.ts`, `src/studio/StudioVideoEditor.tsx`, `src/studio/editorModel.ts` |
| Verification | `tests/overlay-events.test.ts`, `scripts/validate-gaming-overlay.cjs`, `scripts/validate-studio-native-recovery.cjs`, `scripts/validate-studio-native-workspace.cjs` |

## Remaining validation and integration

Physical gameplay across window modes, second-monitor and live DPI changes, real LiveKit calls, macOS, and matched recording/gameplay benchmarks still need validation. This implementation uses the existing APX game catalog and overlay settings. Integration with a separate My Rig or Adaptive Engine service awaits a shared service interface in this checkout. The existing voice-room flow supplies active speakers. Incoming-call delivery requires an incoming-call event source.
