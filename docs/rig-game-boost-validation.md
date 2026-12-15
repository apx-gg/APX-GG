# Game Boost execution and physical validation

## Supported scope

In Rig → Games, associate one executable with one profile, select the performance goal and start the game. Detection uses process names, so verify the executable and avoid ambiguous launcher names. Advanced exposes the temporary plan switch. Disabling that proposal or disabling auto-start revokes future authorization. Stop a live session to restore immediately.

The only write is switching between audited Windows power plans. Performance goals require AC power, at least 20 distinct seconds with system CPU ≥85% in the last 30 seconds of gameplay and no competing sustained GPU, VRAM, memory or storage pressure, known thermal pressure or reported throttle flags. Battery efficiency requires reported battery power and an inactive balanced plan. Missing plan or power-source evidence skips execution. Hardware availability varies. High load suggests pressure. Only driver throttle reports confirm throttling, and neither establishes the cause of low FPS.

Choose Review Game Boost after accumulating measurements. Inspect the proposed plan and risks. Auto-start alone allows monitoring. The optional native confirmation checkbox authorizes the same original and target plan, target name, profile, goal and executable list on future eligible sessions. An overlapping game blocks new changes. APX journals ownership before applying, checks current state, reads back changes and verifies restoration on exit, stop, shutdown or next startup. External plan conflicts require review. A lost process feed ends monitoring after a timeout.

Background mode runs inside the desktop app with Rig closed. It uses a names-and-IDs worker until the detailed Processes view needs counters. Session sampling shares hardware telemetry and stops when no session or other consumer needs it. It does not pause voice, replay, recording or notifications. Run `node scripts/measure-boost-monitor.mjs` on Windows for a separate 30-second worker measurement. The dashboard averages Electron process CPU and working sets, excluding external helpers. Neither measurement substitutes for the full comparison.

## Frame provider

Opt in per game only where the game and anti-cheat permit ETW monitoring. APX checks the Intel Authenticode signer before starting the [PresentMon console](https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md). Set APX_PRESENTMON_PATH to an absolute local path to the Intel-signed PresentMon-2.3.1-x64.exe before starting APX, or use the detected RTSS PresentMonDataProvider installation. No binary is bundled. APX uses a unique session, one PID, stdout and v1 metrics. It requests no elevation, game hooks or injection. If access is denied, leave measurement unavailable.

Intervals are positive MsBetweenPresents on the first valid swap chain for that PID. They represent application presents, which can differ from displayed frames. Reject multi-chain or launcher-dominated benchmark captures unless the measured chain has been confirmed. Recent FPS uses 30 intervals and expires after 3 seconds. Average uses total presents divided by measured time. The slowest 1% and 0.1% use reciprocal mean interval, requiring 100 and 1,000 frames. Dashboard percentiles use nearest ranks and the last 6,000 intervals, with 180 visible points. Stutters count intervals over 50 ms. The offline comparison uses whole captures.

## Matched physical runs

1. Use a game with an allowed reproducible benchmark or replay. Record machine, OS, driver, game version, scene, resolution, quality, refresh, cap, VSync, upscaling, frame generation, power source, original plan and background applications. Warm shaders, stabilize temperature and match starting conditions.
2. In A, quit APX fully and verify no APX or APX-owned helpers remain. In B, run the local desktop build with Rig hidden, a single game profile and APX frame capture off. Use the same independent PresentMon build and arguments for both. Record whether a change actually verified. Repeat B with proposals disabled to isolate monitoring overhead.
3. Start each timed capture at the same scene after warmup. Use a distinct output file and the current game PID for every run.

```powershell
& $env:APX_PRESENTMON_PATH --process_id $gamePid --session_name "RigBench-$gamePid" --v1_metrics --no_console_stats --timed 120 --terminate_after_timed --output_file $csv
```

4. Alternate AB and BA order for at least five valid pairs. Check plan restoration after every B. Log total host CPU, GPU, clocks, temperatures, memory, storage and APX plus helper working sets and CPU time using identical external sampling in both arms. Reject interruptions, thermal drift, wrong PID or scene, missing frames and mismatched settings. Keep rejected runs with reasons.
5. Run `node --experimental-strip-types scripts/compare-boost.mjs closed1.csv 1234 boost1.csv 5678 closed2.csv 2345 boost2.csv 6789` using actual filenames and PIDs. Supply all pairs in closed/boost order. The tool rejects fewer than 1,000 intervals and duration differences over 2%. Inspect all raw differences, median paired differences and variability before judging any benefit.
6. Separately exercise manual decline, exact repeat, revoked permission, overlapping titles, process exit, external plan change and forced APX interruption followed by restart. Verify the original plan independently with `powercfg /getactivescheme`. Check voice continuity, replay saves, recording integrity and essential notifications under both visible and hidden Rig. Use a disposable test session for crash testing with no valuable recording in progress.

Physical comparison, game compatibility, workload continuity and real plan changes remain pending. No FPS benefit has been measured.
