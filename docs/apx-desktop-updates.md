# APX Desktop automatic updates

## Default Windows publication

Push the stable release commit to main with matching version and desktopVersion. Pushing its new vX.Y.Z tag starts the signed release pipeline automatically. Use workflow dispatch on main for a deliberate retry. Do not upload an unsigned build or create a replacement latest.yml when a check fails. See [signing setup](windows-code-signing-and-installer.md) for the required Azure credentials and protected environments.

The first transition from an unsigned beta requires a manual installation of a signed stable build. After that, supported clients check at startup and every 12 hours and download by default, respecting user preferences and workload deferrals. The user chooses when to install and restart.

## Current design

Update checks and installation are owned by `electron/UpdateService.ts`, using `electron-updater`. The renderer receives a narrow validated status/settings IPC bridge. It cannot choose a feed or run arbitrary install commands.

Only packaged, stable, signed Windows x64 builds are enabled. `scripts/build-electron.mjs` marks only production builds with a stable numeric version as `stable`; development, unsigned, prerelease, macOS and other builds are disabled. The current signed release workflow produces the GitHub `latest.yml`, signed NSIS engine installer and its block map. The outer WPF setup remains the download-hub installer; the updater runs the signed per-user NSIS engine directly.

`win.verifyUpdateCodeSignature` remains enabled and the release workflow validates the update feed SHA-512 against the exact installer bytes before creating a draft. The public channel is GitHub Releases over HTTPS. The updater excludes prereleases and downgrades and never installs on ordinary app quit.

The global APX top bar shows download progress and displays **Restart to update** only after Electron reports a successfully downloaded and verified update. The dialog lists release notes, current/target versions and active workloads. Restart is user initiated; active recording, replay capture, finalization, voice calls and exports block it. Before installation, APX flushes pending Studio configuration writes and saves the open Editor project. Game detection can defer downloads; it never triggers an automatic restart.

Update preferences are schema-versioned, validated and atomically written under the local APX user-data directory. The Updates settings section exposes only the Stable channel, automatic download, game deferral, status visibility, manual checks and retry.

## Release requirements and limitations

- Existing 0.3.1 installs cannot update themselves: they must first install a build containing this updater. No release was published as part of this change.
- The next signed stable Windows release must include `latest.yml`, the `APX-<version>-win-x64-engine.exe` asset and its `.blockmap`. The release workflow now verifies and stages these assets.
- Full installed-version-to-version download, signature verification, restart, and user-data preservation still require an isolated signed Windows release test. No production release was created or modified here.
- macOS auto-updates are not enabled because this repo has no signed/notarized ZIP updater target. macOS remains on its existing manual distribution path.
- Unsigned development installers and the local Electron development app intentionally show automatic updates as unavailable. No signature verification is disabled to make them work.
- Failed downloads return actionable errors and can be retried. Installer rollback is not claimed.

## Validation

- `npm run build`: passed.
- `npm run desktop:check`: passed.
- `npm run test:updates`: 3 passed, 0 failed.
- `npm run test:windows-update-assets`: 2 passed, 0 failed.
- Full discovered Node test suite: 124 passed, 0 failed, 0 skipped.
- Production signing, GitHub draft upload and installed-app restart remain untested because no signed release was built or published during this work.
