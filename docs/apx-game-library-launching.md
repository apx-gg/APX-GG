# APX-LIB-002 · Game launching and execution

Recovered Windows SSD checkout, starting at 745254f. Local implementation and automated checks complete. No game launch has been physically validated. The read-only probes did not open or stop Steam, start games, install software or change an account.

## Implementation and trust boundaries

- Game Library cards and selected-game controls support Play, a one-off installation choice, setting a device-local account preference, status, pending validation cancellation, retry, rediscovery and opening Steam. A missing preferred installation stays unresolved until the user selects another. A checked missing path requires rediscovery. Ready means eligible for preflight.
- Electron GameLaunch owns the queue. The preload passes an exact action, profile ID and installation key, or a status/observation request. The main handler requires the trusted top-level APX renderer. No caller-supplied executable, command, arguments, URL or working directory. A location key identifies a registration, never grants execution rights. Main looks up device profiles again, restricts foreground requests, serializes pending work and enforces three seconds between launch attempts. Repeated clicks are blocked. Only native confirmation allows execution. Neither Intel nor Ask can authorize a game.
- Steam reuses RigGameDiscovery and its enabled Steam libraries. One manifest and matching folder must be verified. The registered game binary must be present in that folder. APX constructs only steam://run/ followed by a validated positive decimal AppID. Electron resolves the Steam handler and a fixed read-only Windows check verifies the Valve signature and exact registered argument shape. APX invokes that executable directly with the separator and URI as separate arguments. It never evaluates registry command text. Open Steam uses the signed client with no game arguments after separate consent. Other handler formats fail closed.
- Standalone requires a profile with no launcher associations, a matching local game file and directory, native reselection on every launch and a second native confirmation showing the path and SHA-256 digest. Validation rejects traversal, redirection, common launcher and utility names, recognized managed folders, unsupported paths, hard links, malformed PE headers, DLLs and files outside 1 KiB to 1 GiB. The service repeats validation before dispatch. Execution uses no game arguments, no shell or elevation request, a restricted environment and the executable directory. No free-form options. File checks cannot establish publisher trust or exclude every possible replacement race. Only select trusted standalone software. Direct launch is inappropriate for titles requiring a store client.
- Existing Rig IDs, targets, permissions and optimization history remain authoritative. New registrations preserve canonical IDs. Legacy profiles without a store mapping or canonical association fall back to the local profile identity. The renderer joins by profile and installation. Intel routes remain independently release-gated. Studio shows detected context for one matching profile separately from the selected capture game. No recording, gameplay setting, power plan or optimizer changes are requested by Library. Existing authorized Rig responses to game detection remain independent.

## Compatibility

|Provider|Mechanism, identity and prerequisites|Detection and limitations|Physical status|
|---|---|---|---|
|[Steam](https://partner.steamgames.com/doc/api/steam_api)|Registered signed Steam client, numeric AppID, manifest, installation and confirmed game path. Steam handles sign-in, licensing, updates and startup.|Exact game path, never Steam alone. Steam chooses the managed copy. Multiple matches for one AppID are blocked. Custom client and library roots outside Rig discovery may be unavailable.|Implemented, preflight only. Both open- and closed-client game starts untested.|
|Standalone Windows|Explicit local EXE selection, matching profile and fingerprint. Only games supporting direct startup. No account handling.|Matching registered game processes. A bootstrapper or protected process can leave status unknown.|Implemented, game execution untested.|
|[Epic Games](https://dev.epicgames.com/docs/epic-games-store/protocol-activation)|Store protocol exists. Requires trusted namespace, catalog item, artifact, installed client and authorized session.|Manifest discovery alone cannot guarantee the correct launch tuple or verified handler.|Partial discovery, launch unsupported.|
|[Ubisoft Connect](https://www.ubisoft.com/en-gb/help/connectivity-and-performance/article/installing-a-game-through-ubisoft-connect-pc/000060552)|Installed client and licensed account. Default folder names do not establish valid product IDs.|Manual client startup. No verified adapter.|Partial discovery, launch unsupported.|
|[EA App](https://help.ea.com/en/games/)|Installed EA client and entitled account. No validated local offer-to-launch mapping.|Use client library.|Unsupported, untested.|
|Battle.net|Installed client, signed-in account and game license. No approved product identifier mapping verified here.|No private product database parsing.|Unsupported, untested.|
|[Riot Client](https://support.riotgames.com/en-us/riot/client/riot-client-faq)|Riot client, account and installed product. No trusted product and patch-line mapping integrated.|Default executable detection is insufficient for client or anti-cheat startup.|Partial discovery, launch unsupported.|
|[Xbox and Microsoft Store](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-iapplicationactivationmanager-activateapplication)|Windows activation uses an application user model ID. Requires a registered package and any applicable entitlement.|APX lacks reliable game-to-package mapping. No protected folder access.|Unsupported, untested.|
|[GOG Galaxy](https://support.gog.com/hc/en-us/articles/360003905838-How-do-I-install-GOG-GALAXY)|Galaxy-managed installations require validated product identity and client state. No trusted launch mapping implemented.|Use Galaxy. Independently registered standalone games follow standalone rules only when supported by the game.|Galaxy unsupported, untested.|

Unsupported means APX lacks a validated adapter. It is not a claim that a vendor offers no mechanism. External launches can still be observed by exact registered path during an observation window. No credentials collected.

## Lifecycle, privacy and resources

Validation, launch request, launcher starting and awaiting game are distinct from Running. The existing RigProcessMonitor supplies process paths and creation times. The Library uses an identity-only lease when full Rig metrics are unnecessary. No new continuous process or hardware collector. An initial status refresh requests six seconds of evidence. Launch requests have a 90-second deadline. Confirmed running observations are bounded to four hours. Multiple exact matches can coexist. Two complete absent snapshots produce Exited. Stale, truncated, inaccessible or ambiguous data cannot prove exit. No automatic termination. Cancellation stops pending validation, never an already dispatched process. Startup can require interaction with Steam. Authentication state is not inferred.

The device audit retains the latest 100 entries plus active observations in library-activity-v1.json under Electron user data. It includes identifiers, request time, process creation time when observed, exit observation time, outcome and safe reason. Interrupted states restore as unknown. No command, path or credential is recorded. History is local to the Windows profile. Device history is not cloud or per-account storage. Recently played joins existing completed Rig sessions with confirmed process creation times. No playtime estimates. Exit timestamps describe observation, not exact OS termination. No inference of which caller started an externally observed process.

## Validation

- 417/417 tests passed, zero skipped, failed or cancelled. The 408 baseline includes existing disposable database isolation checks. Nine additional launch tests cover request structure, trusted-frame guard inspection, unsupported adapters, invalid IDs, URI and command payloads, path restrictions, missing and duplicate installations, preference fallback prevention, invocation, external processes, duplicate clicks, ambiguous data, observed exit, cancellation, replacement, timeouts, cleanup and separate Steam client action. Execution and timing in these tests were simulated. IPC guard inspection is not an adversarial live renderer audit.
- Desktop type-check, strict Ask handler check with existing runtime declarations, production frontend and Electron builds passed. Vite retained its bundle size warning including LiveKit. No schema changes. Both Electron UI harnesses passed, including simulated Play, Awaiting game and duplicate disablement. No authenticated end-to-end game session.
- Read-only Windows probe with Steam already running verified its signature and registered handler format. Three Steam manifests, three available installation folders and two with candidate executables. A candidate is not authorization or proof of gameplay. Standalone Node preflight measured 599 ms elapsed, 16 ms Node CPU and +2,859,008 bytes RSS in one run.
- Isolated Electron preflight verified the registered handler and signature, received four identity snapshots and confirmed cleanup. One sample measured 5,632 ms elapsed including an intentional 5.2-second wait, 125 ms host CPU and +14,991,360 bytes RSS. Neither measurement includes all subprocess costs. No gaming, GPU, recording, voice, replay, screen-sharing or combined workload performance claim.

Reproduce locally from the recovered checkout. Only run the physical probes when appropriate for the device. Both probes are read-only.

~~~sh
node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs
npm run desktop:check
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --skipLibCheck --strict --allowImportingTsExtensions --target es2023 --module esnext --moduleResolution bundler build/rig-validation/ask-runtime.d.ts supabase/functions/ask-intel/index.ts
npm run build
node scripts/build-electron.mjs
node scripts/intel/validate-evidence.mjs --measure
node scripts/library-ui.mjs
node scripts/library-preflight.mjs --physical
node scripts/library-electron-preflight.mjs --physical
~~~

## Supervised validation and remaining gates

1. Obtain explicit approval for the chosen installed title. Note Steam state and game version. In Library run Quick Scan, review the actual game EXE rather than the launcher, and register it. Confirm identity and folder before Play.
2. With Steam open, cancel the native prompt first. Verify no game starts. Retry, confirm once and try a duplicate click. Record the request, client state, exact observed process and exit after closing the game normally. Do not close Steam or other applications automatically.
3. Repeat with Steam closed by the user, then with the game already running and started outside APX. Check that Steam alone never updates recent play. Verify sign-in and update waits, then timeout without termination. Redact paths and account data.
4. Use disposable profiles for a missing location, invalid executable and alternate preferred installation. Confirm no silent substitution. Test standalone cancellation and reselection after an authorized material change using a trusted test game. Never tamper with a managed game.
5. Repeat with optional Rig monitoring disabled. With separate consent check existing voice, capture, replay, finalization and recovery continuity. Record actual drops, gaps, overhead and any failure. Keep unsupported adapters disabled.

Before LIB-003 obtain supervised launch and exit evidence, verify managed-client transitions and protected workloads, review native confirmation and file replacement risks, and decide how to handle inaccessible process identities and extended sessions. No LIB-003 work or release authorization implied.
