# APX-LIB-001 · Unified Game Library and Discovery

Local engineering checkpoint on the recovered SSD, based on 20f7e74. Open Game Library under Discover. No launch operation, scheduled scan, new service, database, remote write or release.

## Identity and migration

- src/library/registry.ts extends the existing profile catalog with Intel identifiers and aliases. The title ID is independent of the installation and Rig profile ID. Metadata includes optional publisher, developer, category, Windows platform, known Steam ID, existing cover references and source registration. Unknown fields remain absent. Platform and publisher data are incomplete. Source registration alone cannot establish live coverage.
- src/library/shared.ts routes both Rig and Library through the same desktop discovery bridge. RigGameDiscovery remains the scanner. Rig settings remain authoritative for local paths, executable names, launcher associations, artwork and performance configuration. The existing process monitor owns runtime detection.
- Reading the library joins profiles and completed sessions without rewriting them. Existing profile IDs remain keys for targets, optimizations, memory, receipts, Frame Guard and Game Boost. No bulk conversion or user profile writes were performed. A synthetic two-install migration preserved IDs, targets and history. Matching uses confirmed bindings, known Steam IDs and normalized title aliases. Ambiguous titles, custom names and renamed games may require manual review. A folder hash now distinguishes Deep Scan candidates that previously shared a constant suffix.
- Adding a catalog title or known Steam ID does not prove installation. To register an installation, review its executable, select the title and confirm a Rig profile. New profiles have automatic approval off. Multiple profiles can resolve to one game. The existing 100-profile limit and executable name restrictions apply. No automatic removal when a path goes missing. Edit a moved path in My Rig and run Quick Scan again. File availability is a point-in-time filesystem result, never proof of entitlement, publisher identity or binary trust.
- Account-specific local preferences hold favorites, hidden items, collections, tags, card layout, display choices and sort. Separate device keys hold profile bindings, discovery provenance, location-specific verification timestamps, artwork and Studio file-ID mappings. The Sync type describes a prospective preferences boundary only. No cloud sync. Browser storage is local to the device and subject to quotas. Rig settings and Studio media retain their existing desktop device scope, shared by accounts with access to that OS profile. Local keys are not an OS security boundary.

## Workspaces

Cards use existing identification covers, a neutral fallback or selected local raster artwork. External artwork URLs are unsupported. The board pages 32 cards at a time with lazy image loading. Layout presets are explicitly chosen. Restoring display defaults preserves collections and registrations. Recently played uses completed Rig sessions only. Older profile registrations have no trustworthy added timestamp. Missing installations are grouped with unknown status instead of asserting uninstall.

Social and profiles reuse authenticated profile_games and existing visible friend relationships. No installation data is added to public profiles. Teams keep their membership and roster permissions. Gameplay Analysis samples do not populate Library. Intel navigation supplies a canonical ID to the feed, patch, Meta, competitive and Ask views subject to release controls. For You retains followed-game behavior. The permission-gated Intel reader only adds saved/favorite state, never paths.

Studio associations and recording filters are in the Library detail panel. Counts cover ready local recordings and identified replay clips. Only provider-verified adapter markers matching the capture session with a single game are inferred. Unverified and simulated markers are excluded. Manual links override inference and do not move or duplicate files. Renamed or reimported files with changed IDs may need relinking. Independent editor exports without a replay relationship are not inferred as clips.

## Discovery coverage

|Provider|Local implementation|Physical evidence on this Windows host|
|---|---|---|
|Steam|Supported libraryfolders.vdf and appmanifest metadata|3 records, 3 folders present|
|Epic Games|Supported .item manifests|Directory present, no candidates|
|Ubisoft Connect|Partial default folder heuristics|Location present, no candidates|
|Riot Client|Partial known default executable paths|Default location unavailable|
|EA App, Battle.net, Xbox / Microsoft Store, GOG Galaxy|Automatic identification unavailable|No validated game-specific adapters|
|Rockstar, Minecraft Launcher|Automatic identification unavailable|No validated adapters|
|Standalone|Manual executable and selected-folder candidates|Synthetic review only|

The physical probe used the existing scanner with all implemented adapters. The app respects enabled launcher settings, normally Steam and Epic. No real user registrations were modified. Discovery does not authenticate to launchers. Zero candidates cannot establish that no games exist.

Quick Scan checks launcher metadata and registered primary files. Metadata files are size limited. Deep Scan requires explicit roots, depth and directory limits, bounded queuing and review. It skips common private/system folders, skips symbolic links and supports progress and cancellation. Scans share an exclusion lock. Gameplay, voice, capture, replay and export guards defer work. Hidden views remove scan listeners and request cancellation on unmount. No continuous refresh. Physical protected-workload and very large directory behavior remain unverified.

## Reproduction and validation

Windows x64, Node 26.14.0. From the recovered checkout run the following commands.

~~~sh
node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs
npm run desktop:check
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --skipLibCheck --strict --allowImportingTsExtensions --target es2023 --module esnext --moduleResolution bundler build/rig-validation/ask-runtime.d.ts supabase/functions/ask-intel/index.ts
npm run build
node scripts/build-electron.mjs
node scripts/intel/validate-evidence.mjs --measure
node scripts/library-ui.mjs
node scripts/library-scan.mjs --physical
~~~

408/408 passed including all 400 baseline tests. No skips, failures or cancellations. The eight new tests cover identity, independent installations, migration, unsafe paths, manual registration, favorites and collection persistence, account isolation, Studio evidence, moved and unavailable files, synthetic Steam metadata, selected roots, pause, cancellation and cleanup. Existing disposable database isolation tests passed. No Library schema migration. Desktop and handler checks and both builds passed. Handler validation uses existing local runtime declarations. Vite retained a large-chunk warning including LiveKit.

Isolated Electron interactions passed catalog selection, favorites, layout, collection creation and deletion, account switching, preference restore, simulated executable registration, Quick Scan and unmount. Intel component harness passed. Full signed-in navigation, native dialogs, actual recording associations and live friend permissions still need user-environment validation.

One physical Quick Scan took 13 ms wall time, 15 ms process CPU and +2,031,616 bytes process RSS in the standalone Node probe after bundling. No raw paths were logged. This short sample cannot establish steady-state memory, full desktop cost, gaming neutrality or universal compatibility.

## Prerequisites for LIB-002

The inert FutureLaunch type separates launcher, Windows activation and standalone references. It has no executable action. Before considering implementation, verify provider protocol contracts and entitlement flows, revalidate local identity at use time, define trusted IPC permissions, require explicit user intent and test stale and conflicting associations. No shell interpolation or automatic optimization. Separate authorization required.
