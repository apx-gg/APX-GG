# APX competitive benchmarking · Windows operator guide

Use PowerShell 7 and Node 26 from the recovered worktree root. This procedure requires a person at the PC. It never launches a game, plays for you, changes a setting, starts a call or closes APX. Only use captures permitted by the game and platform. Do not change anti-cheat protections or elevate to bypass an access failure.

## Choose one comparison

Each study compares closed APX with exactly one candidate. Use a separate name for every study. Start with inactive, then monitor and boost. One block contains two runs. Default order is closed/candidate, candidate/closed, closed/candidate, candidate/closed. Complete each run including restoration before starting the other. Set 3–20 blocks, preferably an even number. Do not discard unfavorable blocks.

| Mode | Required state during measurement |
| --- | --- |
| closed | Quit APX through the tray, verify its helpers exited. Windows Game Mode and competing engines off. |
| inactive | APX open, no active Rig monitoring, capture or optimization. |
| monitor | Rig monitoring only. No changes authorized. |
| boost | Game Boost alone, Adaptive in Observe, no Cortex. Record the actual verified actions or none. |
| adaptive | Enable only the Adaptive path. Disable competing manual/automatic boost rules. Use the existing APX-owned frame feed. If conditions prevent safe activation, report it as blocked. |
| minimized | Same as inactive, with the window minimized. Confirm manually. |
| voice | APX with one consenting voice partner, constant audio setup, no other optional workloads. |
| recording | Fixed capture resolution, frame rate, encoder, quality and destination. Check finalization. |
| replay | Fixed buffer length and quality. Check retained footage and segment continuity. |
| combined | Voice, recording and replay together only if supported concurrently. No optimization engines. Never disable mutual exclusions. |
| windows | APX and Cortex closed. Only Windows Game Mode enabled. |
| cortex | APX closed, Windows Game Mode off. Requires existing Razer Cortex installation, active vendor process and explicit -SelectCortex. Do not install it for this test. |

Every physical change requires your separate approval. Confirm modes in their own UI. If isolation cannot be established, stop. The recorder only reads indicators and cannot guarantee that every third-party service is inactive. Check Windows Game Mode in Settings. On the inspected machine AllowAutoGameMode was 0 and AutoGameMode absent. The Windows candidate is blocked while that restriction is present. Do not bypass a policy.

## Establish conditions

The read-only inventory identified a Ryzen 7 5800X, RTX 5060 driver 32.0.16.2147, nominal 32 GB RAM and an active 1920×1080 240 Hz output. Recheck these before testing. Confirm the RTX 5060 is NVIDIA index zero. A 240 FPS objective is a reference, never an enforced cap.

Prioritize Rainbow Six Siege if installed and permitted. Use an available built-in benchmark, repeatable local replay or comparable offline scenario. Confirm the current build supports your chosen method. Never use competitive matchmaking as a timing control. For other installed games use the same fixed-camera replay or built-in workload for the entire study. Avoid menus, shader compilation, transitions and loading. Select a duration that fits the uninterrupted segment after warmup. If the game cannot provide at least 30 comparable seconds, use another scenario.

From a separate terminal that stays open independently of APX, create a study.

~~~powershell
node --experimental-strip-types scripts/rig-competition.mjs init siege-inactive inactive
~~~

Fill every blank string in rig-benchmarks/siege-inactive/conditions.json. Record exact game build, resolution, graphics preset and individual settings, API, upscaling, frame generation, VSync, cap, location and camera path, background apps, monitor arrangement and refresh, power source, warmup procedure, Game Mode protocol, APX build and candidate workload. Keep background tasks, thermal starting state, cooling, overlays, power source and all non-treatment settings fixed. Do a separate shader warmup before the study. Defaults are 60 measured seconds, 30 warmup seconds and a 240 FPS objective. Bounds are 30–300 measured seconds and 5–180 warmup seconds. Validate before preparing any run.

~~~powershell
node --experimental-strip-types scripts/rig-competition.mjs validate siege-inactive
~~~

Use the same signed Intel PresentMon executable for every run. The collector uses the existing local 2.3.1 path or APX_PRESENTMON_PATH. It targets the game PID in a unique session with v1 presentation metrics. No game injection. Do not start a standard Optimization Lab capture in parallel. Leave product frame capture off except when measuring the actual APX feed in monitor, boost or adaptive. In those cases add -IncludeApxFeed to capture. This explicitly accounts for an existing APX-owned provider under the APX tree. It is mandatory for adaptive. The external collector remains the measurement source. Reject dual-session conflicts, gaps or lost traces. Independent collection never grants optimization permissions.

## Run each stage

Prepare before launching or authorizing the candidate. Use the same initial power plan every time. For the first closed baseline use the following commands individually.

~~~powershell
$run = @{Study='siege-inactive';Block=1;Mode='closed'}
./scripts/rig-competition.ps1 @run -Stage prepare
~~~

Manually start the game and set up the intended scenario. Identify the actual rendering PID in Task Manager, not the launcher. Replace the numeric examples below with current process IDs. Verify background apps, Game Mode and engine isolation before supplying the switch. After starting capture, return focus to the game within eight seconds. Stay focused for the configured warmup and timed segment. The collector checks the power policy again before PresentMon starts. Leave time for that read and process startup.

~~~powershell
./scripts/rig-competition.ps1 @run -Stage capture -GamePid 1234 -ConfirmIsolation
~~~

Exit gameplay normally. Let restoration, replay writes and recording finalization complete. Check the session receipt, including original and applied settings. Finish even after an unexpected exit to preserve the observed state.

~~~powershell
./scripts/rig-competition.ps1 @run -Stage finish
~~~

For the paired inactive candidate, repeat with APX running. Use its parent desktop process ID, never a renderer. The closed, windows and cortex configurations omit -ApxRoot. Cortex requires -SelectCortex on all three stages.

~~~powershell
$run = @{Study='siege-inactive';Block=1;Mode='inactive'}
./scripts/rig-competition.ps1 @run -Stage prepare
# Start APX and the game manually, then verify the mode and current PIDs.
./scripts/rig-competition.ps1 @run -Stage capture -GamePid 2345 -ApxRoot 3456 -ConfirmIsolation
# End gameplay and wait for recovery before the final observation.
./scripts/rig-competition.ps1 @run -Stage finish
~~~

Reverse the order for block two. Repeat the schedule printed by init. Existing captures are preserved. If a run fails, keep it and report the incomplete study. Use a new study for a complete replacement series.

## Review and protect workloads

Open each run's review.json. Set gameplayOnly, modeVerified, settingsMatched, noOtherEngine, foregroundConfirmed and restorationChecked true only after direct review. Set windowsGameMode to the observed boolean. Use actions equal to "none" when nothing changed. Otherwise write the exact same action description for the same treatment across blocks and confirm approved and verified only from actual evidence. Record variable details and transaction IDs in notes. Review interrupted restoration through APX's existing recovery tools. If an external change occurred, preserve the conflict. Do not force a plan change or cause a real crash.

For continuity use pass, fail or unknown for every listed item. Verify voice at both ends before, during and after the segment. Inspect captured audio/video time progression and playback, the final saved file and the replay window. Confirm notifications and recovery services using non-disruptive expected events outside timed gameplay. Record relevant timestamps in notes. Missing notification or recovery trials remain unknown. Failed checks exclude a run. Required voice, recording, replay and finalization checks must explicitly pass in their respective modes. Only provide droppedFrames from a real encoder or recording diagnostic with dropSource recorded. Leave null when unavailable. PresentMon dropped presents do not measure dropped recording frames.

## Generate and inspect

~~~powershell
node --experimental-strip-types scripts/rig-competition.mjs report siege-inactive
~~~

Open the timestamped report JSON in My Rig → Optimization Lab → Competitive benchmarking. Review exclusions, before/after policy observations, run variability, collection overhead and all negative results. The local rig-benchmarks folder is Git-ignored. It contains raw frame timing, process IDs, hardware details and reviews. Keep it private. Reports are user-supplied, unauthenticated files and never become optimization evidence.

