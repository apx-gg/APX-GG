# APX Windows signing and installer

## What this repository now does

APX keeps its existing Electron Builder 26 + NSIS packaging, `gg.apx.desktop` application ID, APX product name, and per-user default. The Windows production and development configurations use native assisted NSIS pages; no second Electron runtime or downloaded installer payload was introduced.

The Windows installer is branded from the checked-in APX mark. The welcome page displays “Your game. Your people.”, “A new home for the way you play.”, the desktop version, and either the configured certificate subject or an explicit unsigned-development label. The options page lets users choose desktop and Start menu shortcuts and opt in to Windows startup. Shortcut and startup choices are saved per Windows user and restored on upgrades. The existing install-directory and per-user/system-wide pages remain in place. A fresh install defaults to a Start menu shortcut, while startup stays off unless the user already enabled it. The finish page uses Electron Builder’s real launch-after-install checkbox, and the NSIS progress page reflects actual file operations.

The uninstaller uses APX styling and explains that the online account and cloud content remain. App data deletion is disabled, so local profile preferences are retained. NSIS removes APX binaries and its application-owned shortcuts. Windows system-wide installs remain available through the existing elevated install-mode page; per-user is the default. Upgrade identity is preserved.

The installer uses NSIS’s supported MUI sidebar art and native assisted pages. Its progress is real, and it does not add decorative delays or a second Electron runtime. The native layout is intentionally retained; it does not provide a custom expandable welcome panel or custom animated progress stages.

The existing Electron app startup and onboarding path is unchanged. Electron's packaged `apx://app` HTML responses now receive a CSP that allows the existing HTTPS Supabase, WSS LiveKit, user images, and media flows while blocking plugin objects and untrusted scripts.

The public Windows download card no longer points at the old static blob. It reads the latest GitHub release and enables a download only when the published release contains the expected post-verification signature marker, certificate subject, timestamp state, installer size, checksum, and official asset URLs. The page shows the version, size, publisher, SHA-256, checksums, and release notes when that metadata is valid. Otherwise it directs users to APX Web and offers no installer.

## Signing provider and release gate

The workflow uses Microsoft Azure Artifact Signing with SignTool and its Dlib integration. This avoids exporting a private code-signing key into the GitHub runner. A production package fails closed unless the signing tools and real signing configuration are present. The build signs only APX-owned `APX.exe`, installer, and generated NSIS uninstaller; third-party helpers are left intact. The release is rejected unless all three files have a valid Authenticode signature from the exact configured subject and a trusted timestamp.

After signature verification, the workflow creates a GitHub draft release with the installer, checksum, release metadata, and notes. A protected `windows-release` environment requires its configured reviewer before a separate job re-verifies the signed artifacts and promotes that draft to the public latest release.

Before dispatching `.github/workflows/release-windows.yml`, an administrator must:

1. Create an Azure Artifact Signing account and Public Trust certificate profile, complete Microsoft's publisher identity validation, and assign the release identity the Certificate Profile Signer role.
2. Configure Microsoft Entra workload identity federation for the GitHub subject `repo:apx-gg/APX-GG:environment:windows-signing`.
3. Create the GitHub `windows-signing` environment. Set secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_SUBSCRIPTION_ID`; set variables `APX_SIGNING_ENDPOINT`, `APX_SIGNING_ACCOUNT`, `APX_CERTIFICATE_PROFILE`, and `APX_EXPECTED_PUBLISHER`. The publisher value must exactly match the verified certificate subject; do not guess it.
4. Create the GitHub `windows-release` environment, set `APX_EXPECTED_PUBLISHER` to the same exact certificate subject, and require an independent reviewer before publishing. Limit deployments to `main`.
5. Protect `main` and tags. Dispatch the workflow from `main` with an existing `vX.Y.Z` tag whose commit is already on `main` and whose version matches `package.json` `desktopVersion`.

The first workflow job runs lint, build, type checks, existing tests, Windows release tests, and the production dependency audit. The protected signing job produces a signed installer, verifies the app executable and uninstaller as well, then writes a SHA-256 checksum and release metadata. A separately protected publishing job re-verifies the signed artifact bundle before creating the public GitHub release. The workflow never signs pull-request code and does not publish an unsigned build.

## Commands

- `npm run desktop:package:win` creates a clearly named unsigned development installer; it is never a production download.
- `npm run desktop:package:win:production` requires a Windows runner and real Azure Artifact Signing configuration. It cannot be run in production mode on macOS or without validated publisher values.
- `npm run test:windows-release` checks the download metadata gate.
- `npm run test:windows-installer` checks generated NSIS content and the branded bitmap.

Do not make the old Vercel Blob URL an official download fallback. The first verified public release must be created through the protected workflow.

## Existing behavior and incomplete items

- `electron-builder.yml` already configured a conventional NSIS installer and a macOS DMG. The project has no runtime `electron-updater` dependency or updater client; `verifyUpdateCodeSignature` is configured for any future Builder update flow, but this work does not create an update server or invent update progress UI.
- The repository contains no actual APX Terms of Service or Privacy Policy routes/URLs. The installer does not embed guessed legal links. Add those links when the actual legal destinations exist.
- macOS signing, notarization, and DMG visual redesign remain separate work. The Windows changes preserve the existing DMG target and app identifier.
- The working environment for this implementation is macOS, so the Windows installer was not executed in a clean Windows VM. Fresh install, upgrade, per-user/system-wide, UAC, disk-space failure, cancellation, startup checkbox, uninstall, and SmartScreen acceptance still require Windows 10/11 testing. The build pipeline verifies signatures but cannot promise SmartScreen reputation; reputation depends on Microsoft's service and the signed release's download history.
- The current repository does not contain Azure signing resources, publisher validation, GitHub environment reviewers, or signing credentials. The protected production workflow will stop until the owner sets those up.
