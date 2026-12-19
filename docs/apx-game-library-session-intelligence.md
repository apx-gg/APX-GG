# APX-LIB-005 · Unified gaming sessions

Local Windows implementation on codex/lib004b-windows, parent dcbb774. Automated validation passed. Physical acceptance remains open, including LIB-004B. No live launch, capture, optimization or paid AI operation was performed for this ticket.

## How to use it

Open Game Library → Sessions, or the Sessions tab of a Game Hub. Enable **Track games on this PC** for future observations. Under Privacy, retention and export, choose whether to link Studio captures, associate performance receipts or show optional recap notices. These four settings default off. Dismiss a notice or follow it to the recap. There is no mandatory post-game dialog.

History can be searched by game, launch text and private notes and filtered by local start date, game and favorite. Notes save on blur. Export produces a local JSON summary of the filtered rows, including notes and event labels. It excludes executable paths, media, raw sensor samples and private machine fingerprints. Review free text before sharing. Deleting a session does not delete the underlying recording, launch recovery log or Rig receipt. Storage is local to the Windows application profile, not an encrypted per-APX-account vault. Anyone using that Windows profile could see its history.

## How records are built

GameLaunch remains the process and launch authority. The existing Library lease is renewed while opted in with registered games. No new interval, capture worker or AI service is introduced. Full identity and fresh samples, unique registration and executable paths are required. Pending requests and launcher-only observations have no tracked duration. The first confirmation establishes the start, not a backdated process start. Multiple matching processes share the installation observation. A replacement identity interrupts the earlier record and does not inherit authorization. Different installations may overlap. Two absent samples establish an observed exit. This can include a small sampling delay and cannot prove whether a crash occurred. Already-running games are external.

The new journal consumes confirmed activity, never grants authority and does not deserialize capture handles. gaming-history-v1.json is atomically replaced under Electron userData. Writes are serialized and coalesced. A shutdown or stale identity leaves an interrupted record. Previously active records are classified interrupted on reopen. A freshly confirmed process forms a new observation. Missing time is not reconstructed. Aggregate playtime sums completed observations, so simultaneous games can overlap. Rolling seven and thirty day totals include only the portion inside the period. These are APX-tracked totals, not lifetime statistics.

Retention choices are 7, 30, 90, 180 and 365 days. Up to 500 records, 40 journal events per record and 100 displayed timeline entries. Pruning runs at load, activity changes and history operations. Notes are capped at 2,000 characters. An unreadable journal is preserved and history is unavailable until it can be recovered. The original operational launch log remains independent. Disabling passive tracking does not terminate a prior authorized launch action.

## Evidence and presentation

- The game, installation, profile and session IDs follow the existing registry and launch service. Named profile IDs resolve against available local preferences. A renamed or removed preset may no longer have its original display name. The applied plan is recorded separately.
- Rig evidence requires matching gameplay receipt, Rig session and profile IDs. Linking begins from an unambiguous process match. Available FPS, lows, frame variability, frame budget attainment, Frame Guard observations, CPU, GPU, memory, GPU temperature and optimization logs come from the existing receipt. No duplicate sampling. Historical links depend on the original module retaining its data.
- Studio matches the owned native capture ID or a ready replay's parent ID. A simultaneous unrelated recording is not evidence. Duration, playable verification, dimensions and highlights are shown when available. Wall times for markers are estimated from the recording start and offset. No unsupported health, dropped-frame or sync claim is made. Missing and manually owned media without that identity are not guessed. Incorrect links can be removed and restored without changing file ownership.
- Cached Intel briefs require a safe source link, authority and publication before the session. A link is context, not proof of patch applicability. No new feed fetch or model call. Gameplay Analysis currently exposes demonstration data only, so no analysis record is attributed.
- Advanced details show timeline, receipt actions, restoration, metrics and evidence controls. Compatible comparisons show current minus reference. Missing settings, partial measurements, changed hardware, game version, graphics, frame cap, scenario, workloads, target or actions can block performance deltas. No causal rating is assigned. Recent average trends are descriptive and conditions can differ.
- Competitive puts performance first. Casual moves memories forward. Hybrid combines both. Customize controls visible sections and metrics. Reusable compact, standard and expanded session widgets are available in history. Continue opens the corresponding Game Hub and preserves the normal Play action. Home is unchanged. Reports are lazy loaded and deferred when the resource policy or protected workspace activity blocks them.

## Automated Windows evidence

All 468 regression tests passed in 10.816 s, including the prior 460. Zero failed, skipped or cancelled. The eight additions cover external observation, duplicate prevention, two concurrent installations, restarts, interrupted persistence, private settings, retention, exact evidence, comparisons, cleanup and authorized workload continuity. Existing authorization, capture ownership and recovery tests remained enabled.

Desktop and frontend type-checks passed. Production frontend and Electron builds passed. The existing frontend chunk-size warning remains. The isolated Electron interaction fixture passed with simulated service data, including opening Sessions, favoriting a recap and saving a note. It is not real gameplay.

Reproduce from the reconciled checkout with the existing locked dependencies and local configuration.

```powershell
node --experimental-strip-types --test --test-concurrency=3 tests/*.test.ts tests/*.test.mjs
npm run desktop:check
node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit
npm run build
node scripts/build-electron.mjs
node scripts/library-ui.mjs
node scripts/session-cost.mjs
```

The final synthetic cost run wrote 200 completed observations with 400 forced flushes. Wall time was 821.10 ms, process CPU time 422 ms, end minus start RSS 6,950,912 bytes, journal size 73,895 bytes. This includes Node allocation and filesystem work. It does not measure the process monitor during a game. Four Electron fixture processes showed summed working sets of 538.15 MiB on Library and 544.34 MiB on Hub, with sampled summed CPU readings of 0.363% and 0.321%. Shared pages can be counted twice. These are whole-fixture snapshots, not incremental costs or proof of negligible overhead.

## Supervised physical procedure · all pending

1. Use a separate test profile. Record the build, hardware, drivers, launcher, resolution, settings, target, resource mode and existing protected work. Verify tracking and module links start off. Enable them individually. Confirm opt-out leaves existing operational services intact.
2. Obtain explicit approval for each installed title. Compare APX Play Only and an external launch. Observe launcher wait, actual game PID, start, duplicate prevention, process restart, concurrent games, both exit orders and two-sample close. Check that launcher time is excluded. No competitive input automation.
3. With separate consent for each capture, use a non-sensitive source. Verify a prior manual recording and replay remain untouched. Then exercise an owned native capture, replay, markers, normal finalization and interrupted recovery. Compare IDs, files, durations, marker offsets, playback, quality and any measured drops to Studio.
4. Verify exact Rig receipt IDs and Frame Guard event times. Keep voice and screen sharing under participant consent. Check voice, replay, notifications and finalization. Require separate approval for any supported reversible action. Record original, applied and restored state and test newer manual preference preservation. Keep hardware tuning locked.
5. In an authorized disposable instance, interrupt observation and restart APX. Confirm incomplete classification, no phantom playtime, no recording restart, no reused permission and accurate recovery status. Test link removal, note persistence, filtered export, retention and deletion.
6. Alternate matched runs with APX closed, tracking off and tracking on. Use the same independent measurement provider, warmup, duration and game workload. Compare process-tree CPU, memory, GPU and frame distributions with repeated measurements and report uncertainty. Retain negative outcomes. No gameplay benefit has been measured.

Continue the separate [LIB-004B checklist](apx-game-library-windows-acceptance.md) without changing its acceptance status.
