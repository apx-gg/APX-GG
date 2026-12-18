# APX-LIB-004 · Personalized launch profiles and session orchestration

**Status — partial, pending regression evidence and Windows supervision.** The Cloud worktree starts at 88220174a92d57181e1a2272325a8e9f74d22c25 on codex/lib004. The recovered SSD and its uncommitted files were unavailable. The original main checkout is untouched.

## LIB-004A local recovery update

See the [recovery manifest, reconciliation guide and validation results](apx-game-library-launch-profiles-recovery.md). Current local results are 452/453 including the unchanged missing-archive failure. The 004 and 004A checkpoints are WIP. Physical Windows validation and SSD reconciliation remain pending.

### Permissions and supported integrations

Game Hub Settings → Inspect, revoke or disable automation opens native controls. Review individual scopes, revoke one or all, or disable automation and request release of owned actions. Re-enabling starts without grants. Revocation affects queued and future actions. Use emergency disable to release active sessions as well. A storage failure is reported, with revocation effective in memory until restart. Corrupt permission files disable automation. Ordinary Play remains available.

Main always confirms game launch. For an eligible named profile the user may remember monitoring, APX resource and notification actions for 30 days. The main process binds approval to the device hostname, full registered profile, validated plan, named UUID and exact actions. Standalone plans include an executable digest. Steam plans include the registered executable file identity, size and modification time in addition to the validated client and URI. Material changes require fresh approval. Electron safeStorage protects the bounded file under the Windows user profile. This is an OS user and device boundary. Separate APX account books use distinct local IDs. There is no independent server authentication of the renderer’s account. Temporary overrides, global defaults, external activation and Studio actions cannot store a new grant. A confirmed running external game can receive a one-session approval. Capture always needs the separate native source dialog.

Gameplay deferral covers routine social overlays. Overlay DND also covers routine sync, performance, export and highlight events. Category exceptions leave base policy in force. Calls, speaker indicators, recording, replay, safety, important and critical events bypass this extra filter. Optional count summaries in session details use per-owner counter differences without retaining message bodies. Shared sessions can count the same event. Manual changes close the corresponding filter and take precedence.

Monitoring joins existing Game Boost evidence by registered profile, one exact PID, compatible start time and then the bound Rig session ID. The session panel reports the existing objective, Frame Guard event count, transaction count and restoration state when known. The existing receipt collector matches ended sessions. No extra polling, receipt generation or new optimization permission is introduced. RigGameBoostService continues to own proposals, Adaptive consent and freshness checks, transaction IDs, verified rollback and startup recovery. A launch grant cannot approve or roll back a power plan. Physical tuning, forced eligibility and simultaneous conflicting optimization changes are outside the launch action allowlist.

## Operator guide

Open Library → Game Hub → Settings → Launch profiles. Choose a template, inspect the inherited values, edit the options, name the profile and use Save and prefer. Saving an existing item also renames it. Duplicate makes a new preferred copy. Delete falls back to global when removing the preference. Reset overrides restores template values. Use actions as global default copies the effective action values for the current account. Custom profiles inherit subsequent global changes for fields without overrides.

Library, featured Play and the Hub share an installation picker, named profile picker, Preview and Play without automation. A preview override lasts one submission. Play without automation bypasses profile actions, including the Studio check. Registration validation, native confirmation and normal independent APX services still apply. Use session details to select the primary game, open My Rig or Studio, or request release. Primary selection labels the session and grants no additional privileges.

| Template | Initial behavior |
| --- | --- |
| Play Only | Ordinary Play with all profile effects off |
| Competitive | Request the existing My Rig telemetry lease |
| Casual | Ordinary Play with optional cached headlines |
| Content Creator | Check the current native Studio configuration and storage |
| Custom | Inherit the global actions |

Templates are independent of presentation presets. Each can override monitoring, social overlay deferral, resource mode and Studio behavior. The optional cached headlines and external prompt are per named profile. No subscriptions, API calls, AI generation or hosted schedules are needed to show cached headlines. The cache uses the current account and canonical Hub identifier, existing source checks and expiry. An empty cache is reported explicitly.

## Authorization and lifecycle

- Local profile books use separate account and title keys. Device installation preferences stay in the existing Library registry. Profile data contains no executable path, shell command, capture destination, bearer grant or optimization transaction. Local application storage provides logical account separation. It does not provide a server-authenticated ownership boundary against a compromised renderer.
- The main frame IPC guard, typed allowlist, registered Rig profile, installation key, existing trusted launch adapters and native dialog govern execution. Main lists the concrete requested actions for one launch. Cancellation, replacement of the executable or a failed identity check invalidates the request. A launch template cannot grant access.
- GameLaunch uses the existing process monitor, 90 second request timeout, exact path evidence, ambiguity checks, two consecutive misses for exit and a four-hour observation window. A Steam client alone cannot start effects. Already-running games receive no automatic actions. Observation loss releases temporary leases and signals owned capture finalization. This is a safety cutoff, not evidence of game exit.
- Externally detected games default to observation. An opted-in named profile offers activation in Library. Main rechecks the live session, registration and process after confirmation. Session controls carry the exact session ID. There is no always-on external scanner.
- LaunchSessions records a session UUID, plan, approval time, action time, original override, request, verified override and release outcome. Main writes a bounded local history via a flushed temporary file and rename before acquiring a lease or spawning capture. Failed persistence blocks new effects. This synchronous write path needs latency measurements on the target SSD.
- Resource actions use the Resource Coordinator and existing protected locks. All five modes are available, with Battery Saver gated on battery power. Overlay deferral covers messages, friends, community and team notifications. It leaves calls, critical notifications and other recovery paths alone. Manual preference updates revoke the corresponding temporary override. Shared leases survive until the last owner releases. A conflicting mode is declined with a degraded state. Verification checks APX lease state, not hardware performance.
- Studio checks native availability, source, configured destination, free space and full session or Both preferences. Native session needs an additional Record once prompt after process confirmation. The chosen source may include other applications. Both uses Studio’s replay duration and replay worker. APX retains the recording ID, waits for worker start and records completion from Studio. Only the specific in-memory recording object may be stopped. Unrelated and replacement captures stay untouched. Quit waits for tracked finalizers. Existing native journal recovery and saved highlight handling remain in Studio.
- No new power plan, tuning, optimizer, polling loop, capture worker implementation or communications engine. Game Boost, Adaptive Performance, Frame Guard, targets, transactions and receipt generation remain independently governed by My Rig. Use the Hub’s existing performance and session links for data that actually exists.
- On restart, interrupted activity becomes unknown. Process-local overrides expire with APX. The history reader validates installation, timestamps and session IDs and discards replayable grants and stop handles. Interrupted capture records flag Studio review. No old command is replayed. A failed release remains recovery required until verified. Missing or corrupted local history cannot prove a prior restoration.

## Reliability audit and automated checks

The LIB-003 adaptive service test creates one timestamped telemetry array and reuses it across asynchronous filesystem operations. The final assertion expects the write callback to close the gate. A 4.1 second injected wait reproduced the missing rejection. The live measurement gate refuses samples older than four seconds before reaching that callback. This demonstrates a timing failure mode. The original run had no trace proving its exact cause. The test now uses a test-scoped Date clock around the synthetic scenario. Real asynchronous journal I/O, all assertions and production freshness limits remain in place. The delayed variant passed after the change. Twelve separate runs passed all seven adaptive tests each.

The Windows-only discovery fixture also waited indefinitely on POSIX because the scanner rejected every root before emitting pause. The isolated esbuild fixture maps temporary test files to a simulated Windows drive with Windows path semantics. The pause promise is local and fails if the scan finishes early. Windows uses native paths. This covers two formerly Windows-only synthetic Library cases without removing their assertions. Production discovery is unchanged.

The original LIB-004 regression on Linux with Node 24.22.3 passed 439 of 440 tests in 61.35 seconds, with zero skips or cancellations. All 17 new tests passed. The 423 baseline cases produced 422 passes and one failure. The unchanged archived PresentMon comparison in tests/rig-boost-compare.test.mjs failed on missing docs/rig-validation-2026-12-12/control-qpc.csv. Git contains only protocol.md and report.md in that folder. Restore the full original archive before rerunning. No substitute measurements were generated. Database isolation fixtures, desktop and handler type-checks, production frontend, Electron bundle and interactive Library harness passed. The existing Vite large chunk warning remains. For the later WIP checkpoints and current counts see LIB-004A above.

Run the following from the worktree with locked dependencies installed.

```sh
node --experimental-strip-types --test --test-concurrency=3 tests/*.test.ts tests/*.test.mjs
node tests/rig-adaptive-engine.test.ts
npm run desktop:check
mkdir -p build/rig-validation
test -f build/rig-validation/ask-runtime.d.ts || echo "declare const Deno:{env:{get(name:string):string|undefined};serve(handler:(request:Request)=>Promise<Response>):void}" >build/rig-validation/ask-runtime.d.ts
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --skipLibCheck --strict --allowImportingTsExtensions --target es2023 --module esnext --moduleResolution bundler build/rig-validation/ask-runtime.d.ts supabase/functions/ask-intel/index.ts
npm run build
node scripts/build-electron.mjs
node scripts/library-ui.mjs
git diff --check
```

The handler check uses a local ambient declaration for Deno.env.get and Deno.serve. No database schema, service deployment or hosted AI change. The headless Electron fixture blocks network requests and uses simulated accounts, media and game activity. It exercised profile save, duplication, deletion, preview cancellation, navigation, pending Play and unmount. Four Electron processes measured 403.46 MiB summed working sets and 2.07% summed CPU on the board, then 411.80 MiB and 4.31% after Hub interactions. These snapshots include shared pages and harness activity with GPU disabled. They cannot establish sustained usage, recording quality or incremental gaming cost.

## Supervised Windows procedure

All cases below remain pending. Obtain explicit approval for each installed title, capture source, audio scope, recording destination and disruptive test. Never change hardware tuning in this procedure. Use a disposable APX test account, non-sensitive media and a consenting call participant. Record build, OS, registration ID, launcher, session ID, prior preferences, active owners, free storage and timestamps. Stop if a real workload is at risk.

1. **Play Only.** Select an approved installation. Cancel the native dialog, then approve a retry. Confirm no telemetry, recording or overlay change from the profile. Compare launcher startup with the first exact game process. Verify duplicate clicks do not create another invocation.
2. **Competitive.** Preview telemetry. Test decline, approval and Play without automation. Confirm shared Rig monitoring ownership and inspect existing target and receipt links. Verify no power plan or Adaptive permission changes.
3. **Content Creator.** Check source, audio and disk readiness. Decline recording once. With separate consent, run Native session using Both. Verify one recording ID, replay status and a saved highlight. Confirm unchanged dimensions, frame rate, encoder and audio.
4. **Custom.** Inherit global defaults, override mode and social deferral for one launch, inspect the preview and change a preference manually during play. Confirm critical warnings and calls remain available. Verify the newer preference survives release.
5. **Launch failure.** Use a disposable registration with a missing fixture file. Check unavailable state, no invocation and no leases. With consent test client cancellation, launcher exit and the startup deadline. Never kill an unrelated process.
6. **Already running and external.** Start the approved game independently. Check Observe only and the optional activation prompt. Decline, then approve a fresh request. Verify one session, exact process evidence and no capture before separate recording consent.
7. **Studio failure.** Use a disposable configuration with an unavailable source or inaccessible test folder. Verify gameplay continues with a visible finding. Do not fill the system disk.
8. **Continuity.** During a consenting call and screen share, start with manually owned recording or replay. Verify microphone, speakers, share, samples and replay survive launch, release and game exit. Record any interruptions.
9. **Exit and restoration.** Close the game normally. Verify two absence samples, finalization and playable media, preserved highlights, original policy or newer user choice, lease counts and issue history. Repeat with a supervised game crash fixture. Compare only actual receipts.
10. **Recovery.** On an isolated test instance with no valuable work, obtain separate permission to interrupt APX during a test recording and again during restoration. Relaunch, inspect Studio recovery and prior activity, verify no stale grant executes and check settings directly. Preserve logs for any unresolved outcome.
11. **Multiple games.** Authorize two titles individually. Test shared and conflicting modes, primary selection and ambiguous capture refusal. Exit in both orders. Verify shared workloads continue until their last owner releases and no automatic game termination occurs.

## Remaining scope before LIB-005

Require the original Rig archive, full regression pass, SSD reconciliation, Windows evidence, measured policy and recording continuity, authenticated profile ownership and reviewed recurring authorization before sign-off. Unattended external activation remains unavailable. No profile-driven optimization transaction, automatic target switching, replay-only startup, automatic marker creation, team navigation, presence mutation or message-content digests. Cached briefing coverage is limited to Hub headlines. No automatic debrief or new analytics. Native readiness is advisory, replay request status does not verify saved highlights, and capture identity is tied to an approved Studio source rather than proof that the source contains only the game. Post-crash media reconciliation still needs supervised Studio review. LIB-005 has not started.
