# APX Windows signing and installer

## What this repository now does

APX keeps its existing Electron Builder 26 + NSIS installation engine, `gg.apx.desktop` application ID, APX product name, per-user default, and existing app-data/upgrade behavior. The distributed setup is a lightweight native WPF bootstrapper compiled against the Windows .NET Framework already present on supported Windows releases. It embeds the signed NSIS payload; it does not download an engine or add an Electron runtime.

The bootstrapper uses a custom dark, accessible WPF window and presents three stages: “Your game. Your people.”, “Making yourself at home.”, and “You’re all set.” The main flow hides the NSIS wizard and invokes the existing engine silently. It verifies the embedded engine’s SHA-256 before launch, receives preparing/finalizing status markers from NSIS, waits for the engine’s real exit status, then checks for the installed APX executable and packaged app resources before showing success. Its progress indicator is indeterminate while NSIS performs the real file operations; it never invents a percentage. The optional installation options expose the install folder, shortcut choices, startup preference, and all-users selection. New installs default to the current user. Existing machine-wide installs keep their scope and location; shortcuts and startup choices are restored on upgrades. The existing version guard remains in the NSIS engine, and the wrapper preflights newer installed releases to show a native error instead of the hidden wizard’s message. The “Enter APX” button launches the verified installed executable.

The uninstaller uses APX styling and explains that the online account and cloud content remain. App data deletion is disabled, so local profile preferences are retained. NSIS removes APX binaries and its application-owned shortcuts. Windows system-wide installs remain available through the existing elevated install-mode page; per-user is the default. Upgrade identity is preserved.

The WPF bootstrapper targets the .NET Framework 4.8 compiler/runtime available on the Windows build machine and supported Windows 10/11 systems. It adds the WPF interface code and APX mark to the existing installer payload without bundling a second runtime. Only Windows .NET/Win32 controls are used; the visible installer window is not an Electron application. Window controls expose UI Automation names, standard keyboard navigation is retained, and transitions honor Windows’ client-area animation preference. The NSIS engine remains independently buildable for troubleshooting, but the packaged installer uses the native wrapper for the normal install flow.

The existing Electron app startup and onboarding path is unchanged. Electron's packaged `apx://app` HTML responses now receive a CSP that allows the existing HTTPS Supabase, WSS LiveKit, user images, and media flows while blocking plugin objects and untrusted scripts.

The public Windows download card no longer points at the old static blob. It reads the latest GitHub release and enables a download only when the published release contains the expected post-verification signature marker, certificate subject, timestamp state, installer size, checksum, and official asset URLs. The page shows the version, size, publisher, SHA-256, checksums, and release notes when that metadata is valid. Otherwise it directs users to APX Web and offers no installer.

## Signing provider and release gate

The workflow uses Microsoft Azure Artifact Signing with SignTool and its Dlib integration. This avoids exporting a private code-signing key into the GitHub runner. A production package fails closed unless the signing tools and real signing configuration are present. The build signs only APX-owned `APX.exe`, installer, and generated NSIS uninstaller; third-party helpers are left intact. The release is rejected unless all three files have a valid Authenticode signature from the exact configured subject and a trusted timestamp.

After signature verification, the workflow creates a GitHub draft release with the installer, checksum, release metadata, and notes. A protected `windows-release` environment requires its configured reviewer before a separate job re-verifies the signed artifacts and promotes that draft to the public latest release.

Before enabling releases through `.github/workflows/release-windows.yml`, an administrator must:

1. Create an Azure Artifact Signing account and Public Trust certificate profile, complete Microsoft's publisher identity validation, and assign the release identity the Certificate Profile Signer role.
2. Configure Microsoft Entra workload identity federation for the GitHub subject `repo:apx-gg/APX-GG:environment:windows-signing`.
3. Create the GitHub `windows-signing` environment. Set secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_SUBSCRIPTION_ID`; set variables `APX_SIGNING_ENDPOINT`, `APX_SIGNING_ACCOUNT`, `APX_CERTIFICATE_PROFILE`, and `APX_EXPECTED_PUBLISHER`. The publisher value must exactly match the verified certificate subject; do not guess it.
4. Create the GitHub `windows-release` environment, set `APX_EXPECTED_PUBLISHER` to the same exact certificate subject, and require an independent reviewer before publishing. Limit deployments to `main`.
5. Protect main and release tags. Set the GitHub Actions variables VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for the public desktop client. Push a new vX.Y.Z tag from main with matching package version and desktopVersion to start publication. Manual dispatch from main remains available for retries.

The first workflow job runs lint, build, type checks, existing tests, Windows release tests, and the production dependency audit. The protected signing job produces a signed installer, verifies the app executable and uninstaller as well, then writes a SHA-256 checksum and release metadata. A separately protected publishing job re-verifies the signed artifact bundle before creating the public GitHub release. The workflow never signs pull-request code and does not publish an unsigned build.

## Commands

- `npm run desktop:package:win` builds the NSIS engine and creates a clearly named unsigned development installer on Windows; it is never a production download. On macOS it stages the engine and WPF sources so `Build-APXInstaller.ps1` can produce the Windows executable in a Windows environment.
- `npm run desktop:package:win:production` requires a Windows runner and real Azure Artifact Signing configuration. It cannot be run in production mode on macOS or without validated publisher values.
- `npm run test:windows-release` checks the download metadata gate.
- `npm run test:windows-installer` checks the NSIS payload handoff, WPF bootstrapper, signing hooks, and the branded bitmap.

Do not make the old Vercel Blob URL an official download fallback. The first verified public release must be created through the protected workflow.

## Existing behavior and incomplete items

- `electron-builder.yml` already configured a conventional NSIS installer and a macOS DMG. The project has no runtime `electron-updater` dependency or updater client; `verifyUpdateCodeSignature` is configured for any future Builder update flow, but this work does not create an update server or invent update progress UI.
- The repository contains no actual APX Terms of Service or Privacy Policy routes/URLs. The installer does not embed guessed legal links. Add those links when the actual legal destinations exist.
- The macOS DMG now uses official APX-branded 1× and 2× backgrounds, a fixed 540 × 380 Finder window, and drag-to-Applications instructions. macOS signing and notarization remain separate work.
- Windows verification must cover fresh installs, existing per-user and machine-wide upgrades, UAC, option persistence, missing/altered payloads, disk-space errors, uninstall, and signed SmartScreen behavior. A development build is explicitly unsigned and cannot establish SmartScreen reputation.
- The current repository does not contain Azure signing resources, publisher validation, GitHub environment reviewers, or signing credentials. The protected production workflow will stop until the owner sets those up.
