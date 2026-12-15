# Reproducing the measurement

Run PowerShell 7 at the recovered worktree root. Keep raw files unchanged and use fresh block numbers. Never run the synthetic control at the same time as gameplay.

## Control

Build locally with `npm run build` and `node scripts/build-electron.mjs`. In a Visual Studio x64 developer shell create `build/rig-validation` then run

```
cl /nologo /EHsc /O2 scripts\rig-present-control.cpp /Fo:build\rig-validation\Control.obj /Fe:build\rig-validation\RigTimingControl.exe d3d11.lib user32.lib
node scripts/rig-control-check.mjs
./scripts/rig-control-overhead.ps1 -FirstBlock 20
node scripts/rig-aggregate.mjs --control 20 21
```

The check replays the archived direct CSV against independent before-Present timestamps. The optional `--live` check requires unused output names. The overhead script copies the built Electron app to a disposable profile, skips its splash, hides the renderer and quits on a marker or timeout. Only the monitor profile has a game association. It explicitly disables plan changes. The capture is external in every arm. Check the session PID, state and actions in session.json. The idle arm must have no sessions. Do not treat a blocked or empty renderer as representative of a signed-in session.

## Five gameplay modes

Choose an allowed offline in-game benchmark or deterministic replay with a stable rendering process. Record game build, executable, scene/seed, camera route, resolution, preset, render scale, cap, display mode, VSync, VRR, ray tracing, upscaler, frame generation, driver, OS, thermal state, plan, power source and all background workloads. Use the same scenario identifier and settings throughout. Keep PresentMon external and disable internal frame measurement in every timed arm. First check internal capture separately against a dedicated reference pass. Start only after shader warmup and a repeatable temperature plateau. Never change protections or elevate the collector to work around access restrictions.

| Code | Mode | Verification |
|---|---|---|
| A | closed | Quit APX, check the tray and all worker processes. |
| B | inactive | APX home, Rig inactive, no profile detection or background telemetry. |
| C | monitor | Rig background monitoring active, no plan proposal allowed. |
| D | boost | Game Boost active, native approval and verified transaction, window behind game. |
| E | minimized | Same verified transaction type as D, APX minimized. |

Use blocks ABCDE, BCDEA, CDEAB, DEABC and EABCD plus each reverse, alternating direction. Repeat rejected blocks and keep reasons. This balances position and direction. Cool down and restore the original plan between runs. Verify each transition via `powercfg /getactivescheme` and session history. If hardware evidence skips the action, record a skipped attempt and exclude it from D/E. Never force eligibility. Preserve recordings and user data. Exercise conflicts and interruption only in isolated state.

Example with actual process IDs substituted, using a fresh block number

```powershell
./scripts/rig-benchmark.ps1 -GamePid 1234 -Mode closed -Block 101 -Scenario 'fixed-scene-v1' -Seconds 120
./scripts/rig-benchmark.ps1 -GamePid 2345 -ApxRoot 3456 -Mode inactive -Block 101 -Scenario 'fixed-scene-v1' -Seconds 120
```

For the other runs choose monitor, boost or minimized. Supply the root Electron PID. Return focus to the game during the eight-second countdown. The collector checks foreground, process lifetime and plan stability. Reject menus, loading, alt-tabs, scene changes, partial runs, wrong adapter, incomplete process trees, ETW warnings about lost events, unrelated work or thermal drift. Focus sampling can miss short transitions. Menus cannot be identified from presentation intervals alone. Manually check every scene and process, then save review.json alongside each accepted meta.json with boolean fields gameplayOnly, modeVerified, settingsMatched, foregroundConfirmed and restorationChecked. Set each true only after verification. Keep the full configuration and evidence with the run.

Run `node scripts/rig-aggregate.mjs 101 102 103 104 105 106 107 108 109 110` for complete blocks. The script checks PID, executable name, single swap chain, increasing timestamps, interval agreement, duration within 2%, sample count and telemetry coverage. It reports means, sample standard deviation, ranges and paired differences against closed. Keep dropped presents visible. Compare improvements against variability and measurement cost. Review outliers and require consistent repeatable changes before drawing conclusions.
