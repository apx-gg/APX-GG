# APX-LIB-004A recovery and Windows handoff

## APX-LIB-004B · Windows reconciliation · 2026-12-19

[Windows acceptance record](apx-game-library-windows-acceptance.md) · Recovered 8822017 → 2b19a33 → 17ec5bc on codex/lib004b-windows. All 453 tests passed including the recovered Rig archive, plus three adaptive reruns, both type-checks, both builds and the Electron fixture. Checklist 1–2 complete. Supervised checks 3–12 deferred by operator. LIB-004 remains open.

The following cloud notes are historical. Use the Windows integration checkout in the acceptance record for further work. The original SSD copy and transfer are recovery references.

---

**Local WIP. Acceptance is open.** Cloud is the working source until a reviewed Windows handoff. No SSD checkout was mounted. No claim is made about uncommitted SSD files.

## Chain of custody

Repository `https://github.com/apx-gg/APX-GG.git`, branch `codex/lib004`, worktree `/workspace/APX-LIB-004`. The original Cloud main worktree at 277c1de stayed clean. The verified base is `88220174a92d57181e1a2272325a8e9f74d22c25`. Before editing, 19 modified and nine untracked files were inventoried. The original patch SHA-256 is `a550e5d6b0308af15eb8b2ed273b077400bb580564db3483fee40a59a236fd65`.

An independent Git index loaded the base and applied the original patch. The resulting tree matched the complete staged tree byte-for-byte, including new files and modes. Both had tree ID `d9abc89a4152704ee9e8f79a338fa961755d4592`. WIP commit `2b19a3383f5854d77c038dcd412de44c9c405b58` preserves that exact state. The later 004A checkpoint includes this ancestor.

Local artifacts under `/workspace/scratch/lib004a` include the original status inventory, NUL-delimited file list, SHA-256 manifest, separate untracked.tgz, validation logs and a transfer directory. The initial manifest is for the original WIP tree. The transfer manifest covers the cumulative handoff. The earlier `/workspace/scratch/APX-LIB-004.patch` is historical. Do not layer it over the cumulative patch or bundle.

## Reconcile on Windows without altering the original

1. Freeze edits in Cloud and on the SSD. Record the Cloud tip and the transfer SHA-256 values independently. Copy the transfer folder outside both repositories. Verify every SHA256SUMS entry with Get-FileHash. Stop on any mismatch.
2. In the Windows checkout inspect `git remote get-url origin`, `git rev-parse --show-toplevel`, `git worktree list`, `git branch --show-current`, `git rev-parse HEAD`, `git status --porcelain=v1 -uall`, `git diff --stat`, `git diff --cached --stat`, `git ls-files --others --ignored --exclude-standard` and `git submodule status`. Confirm the exact GitHub owner and repository, including for SSH URLs. Confirm `git rev-parse 8822017^{commit}` resolves to the full base above. Quote the revision in PowerShell. Check `git merge-base --is-ancestor 8822017 HEAD`. Divergence or a missing base needs a separate history review.
3. With APX closed by the operator, take a verified filesystem backup of the entire SSD worktree, actual Git common directory, local worktree metadata, untracked and ignored evidence, and any submodules. Preserve secrets privately. Record checksums and both staged and unstaged binary diffs using Git's --output option. Do not stash, clean, reset or overwrite. Pause on unresolved merges, path case collisions, links, long-path problems, unknown data or incomplete backups.
4. Use a **separate disposable clone** on a Windows volume with sufficient space. Use the clean committed SSD HEAD as the starting point. Keep the original staged and unstaged distinction in the backup. Reapply reviewed SSD-only changes in order to a dedicated branch in the clone and checkpoint them there. Compare untracked files against incoming names before copying any of them. Include intentional source files only. Never add raw measurements or secrets to a source checkpoint.
5. In the disposable clone verify the bundle and fetch into a new, unused local ref. Use a Git-compatible shell or PowerShell 7. Stop on any failed command. Substitute the actual transfer directory.

```powershell
$transfer = 'D:\APX-transfer'
git bundle verify "$transfer\LIB004A.bundle"
git fetch "$transfer\LIB004A.bundle" refs/heads/codex/lib004:refs/heads/incoming-lib004a
git log --oneline 8822017..incoming-lib004a
git diff --name-status 8822017 incoming-lib004a
git diff --stat 8822017 HEAD
git apply --check --index "$transfer\LIB004A.patch"
git merge-tree --write-tree HEAD incoming-lib004a
```

6. Compare overlaps manually, especially Electron launch, Rig, Studio, Overlay, Library preferences, tests and both trackers. Patch rejection can mean an existing partial implementation. Check ancestry and inspect the diff before proceeding. If already integrated, avoid duplicate application. A clean patch check alone does not authorize a merge. After reviewing both histories and confirming the backup, merge the incoming branch only in the disposable integration branch. Resolve conflicts individually, preserving SSD edits. Never combine bundle merge and patch application. Keep the source checkout untouched.
7. Verify the integrated file inventory, local-only files, tracker status and complete regression results. Run the supervised checklist below. Record the integrated commit and retained deviations. Only after explicit handoff designate the reviewed Windows integration branch authoritative and leave Cloud and the original SSD snapshot read-only for recovery. No push is required.

## Missing evidence

The unchanged test in `tests/rig-boost-compare.test.mjs` named **archived PresentMon control matches independent QPC and both process-tree blocks validate** stops in `scripts/rig-control-check.mjs` reading `docs/rig-validation-2026-12-12/control-qpc.csv` with ENOENT. The direct replay and subsequent aggregate assertions are mandatory. The separate deterministic paired CSV comparison passed.

The [protocol](rig-validation-2026-12-12/protocol.md) and [report](rig-validation-2026-12-12/report.md) are the only archived files in accessible Git history, introduced at 90295c4. Searches of local branches, Git object paths, unreachable blobs, both worktrees, accessible temporary files, scratch and mounts found no raw archive. The current and introduction-commit ignore rules show no exclusion of this docs path. The separate root rig-benchmarks rule does not cover it. Intentional exclusion cannot be established.

The original report describes 050053d with local edits on Windows 11, a hidden 320×240 D3D11 probe and Intel-signed PresentMon 2.3.1. This is a synthetic workload measured on real hardware. Replaying genuine archived evidence works without Windows. Acquiring new evidence needs Windows, the physical hardware clock, graphics driver and ETW. No installed game or power-plan change is required for these controls.

Recover the whole original folder from the SSD or a trusted backup into a separate evidence copy. Verify source provenance, hashes if available, dates, reported PIDs and results before copying into a disposable test checkout. The minimum input set under the dated directory is:

- control-qpc.csv with header `pid,index,qpc,frequency,hresult`, sequential zero-based indices, successful results, positive frequency and a single PID. The report records PID 29888 and 1,349 intervals.
- control-present.csv with matching PID, v1 PresentMon CSV including ProcessID, SwapChainAddress and msBetweenPresents. The direct replay checks matching frame count and elapsed times within 1 ms.
- Six folders run-2-closed, run-2-inactive, run-2-monitor, run-3-closed, run-3-inactive and run-3-monitor. Each requires meta.json, frames.csv and telemetry.json. Inactive and monitor runs also require session.json. Preserve provider logs and per-arm QPC files.
- Metadata must identify matching game, scenario, duration, block, mode, control flag, PID, unmodified plan and empty rejection list. Frames need Application, ProcessID, SwapChainAddress, TimeInSeconds, msBetweenPresents and Dropped. Preserve raw encoding and order. The aggregate checks 1,000 frames per arm, one chain, interval and coverage checks, telemetry timing, idle session absence, completed matching monitored PID and no applied actions. Ordinary gameplay aggregation must reject these control blocks.

### Fresh Windows capture when recovery fails

Fresh evidence cannot recover the historical measurements. Use a new isolated checkout and dated evidence storage. The scripts hard-code the historical folder, so treat that path only as scratch inside the new checkout. Record current commit, changes, system, driver, power source, display, tools, timestamps, checksums and approvals. Do not relabel these files as the original captures. Obtain operator authorization before measurements. Use an unprivileged Visual Studio x64 developer PowerShell 7 session, Intel-signed PresentMon 2.3.1 and no game or other APX/Electron workload. Inspect the scripts before executing. Stop on any unsuccessful command, privilege error, output collision, rejected run or failed signature.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
npm ci
npm run build
node scripts/build-electron.mjs
New-Item -ItemType Directory build/rig-validation
cl /nologo /EHsc /O2 scripts\rig-present-control.cpp /Fo:build\rig-validation\Control.obj /Fe:build\rig-validation\RigTimingControl.exe d3d11.lib user32.lib
$dir = 'docs/rig-validation-2026-12-12'
$env:APX_PRESENTMON_PATH = 'C:\Program Files (x86)\RivaTuner Statistics Server\Plugins\Client\PresentMonDataProvider\PresentMon-2.3.1-x64.exe'
$sig = Get-AuthenticodeSignature -LiteralPath $env:APX_PRESENTMON_PATH
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike 'CN=Intel Corporation,*') { throw 'Invalid provider' }
if (Get-ChildItem $dir | Where-Object Name -NotIn 'report.md','protocol.md') { throw 'Use a fresh checkout' }
$probe = Start-Process -FilePath .\build\rig-validation\RigTimingControl.exe -WindowStyle Hidden -PassThru -RedirectStandardOutput "$dir/control-qpc.csv"
$name = 'APX-Control-' + [guid]::NewGuid()
$pm = Start-Process -FilePath $env:APX_PRESENTMON_PATH -ArgumentList @('--process_id',$probe.Id,'--session_name',$name,'--output_stdout','--v1_metrics','--no_console_stats','--terminate_on_proc_exit') -PassThru -WindowStyle Hidden -RedirectStandardOutput "$dir/control-present.csv" -RedirectStandardError "$dir/control-provider.log"
if (!$probe.WaitForExit(90000) -or !$pm.WaitForExit(30000)) { throw 'Inspect probe and collector' }
if ($probe.ExitCode -ne 0 -or $pm.ExitCode -ne 0) { throw 'Rejected capture' }
node scripts/rig-control-check.mjs
./scripts/rig-control-overhead.ps1 -FirstBlock 2
node scripts/rig-aggregate.mjs --control 2 3
node --test tests/rig-boost-compare.test.mjs
```

The overhead helper now parenthesizes the second block number to avoid array addition in PowerShell. Confirm the intended pair is 2 and 3 before use. This script has only been reviewed statically in Cloud. The probe waits 3.5 seconds before presenting. A provider that attaches late invalidates the direct comparison. Preserve failures and investigate, never edit rows. The optional --live mode writes drain outputs and cannot create the direct CSV pair. Use blocks 2 and 3 only in an empty isolated checkout for the fixed regression paths. For subsequent independent acquisitions use unused numbers as the protocol directs. Keep the fresh archive and log separate pending explicit review of the evidence replacement.

## Validation and remaining acceptance

The Cloud suite ran 453 tests, 452 passed and one failed due to missing evidence. Zero skips, cancellations or unexecuted automated cases. Of the original 423, 422 passed. All 17 LIB-004 and 13 LIB-004A additions passed. The single evidence blocker is the same failed test, counted once. No assertions or baseline archive checks were removed. Local database and role isolation, authorization, recovery, conflict, manual capture and protected-workload simulations ran within this suite.

The adaptive fixture uses test-scoped mocked Date only. Each test context restores its clock, while filesystem operations, the event loop, deadlines and asynchronous cleanup remain real. Its service closes and temporary directory is removed in finally. All 20 fresh Node invocations passed 7/7, plus a separate 7/7 run with 4.1 seconds inserted before the write gate. Production freshness, consent and Adaptive restrictions are unchanged. The earlier missing rejection is reproducible with expired telemetry, though the historical failure has no trace proving a unique cause.

Desktop type-check, strict Ask handler type-check using the prior local Deno declarations, production frontend and Electron bundle passed. The Vite chunk-size warning remains. Two interaction runs under load failed at Settings and Performance. The isolated Electron harness now waits for the actual Hub navigation and selected tab with bounded retries. The updated harness passed including permission entry, DND persistence, editor and Play interactions. It uses a simulated desktop bridge. Native Windows dialogs and OS encryption remain unvalidated.

### Supervised Windows acceptance checklist

All **12** cases are unexecuted and blocked by the unavailable Windows workspace. Record observed results and failures separately. Never authorize a game, capture, communication or system change by selecting a template. Do not proceed with a physical action without separate explicit authorization.

1. Verify the original evidence archive, or document a supervised fresh acquisition and its review. Run both comparison scripts and the archived regression.
2. Reconcile files, install locked dependencies and run the full [validation commands](apx-game-library-launch-profiles.md). Require all checks on the target build.
3. Select an authorized installed Steam title. Check cancel, launcher-only wait, actual PID, duplicate prevention and Play Only.
4. Exercise Competitive, compare the exact Rig session, current target and Frame Guard observations, then inspect the matching receipt.
5. Inspect once, remember and revoke on a named Custom profile. Restart, edit scope, switch Windows user and test emergency disable during startup. Confirm ordinary Play remains available.
6. Test Content Creator with a non-sensitive source. Reject capture first. Confirm separately, check storage failure and verify finalization and saved media.
7. Start a manual recording and replay beforehand. Check continuity through game exit, replacement capture and emergency release.
8. Keep a consenting voice call and screen share active. Verify connection, devices and audio quality throughout.
9. Exercise social deferral, DND, allowed categories, priority exceptions, count summaries and a manual edit before exit.
10. Verify resource restoration, shared leases, conflicting modes, primary selection and two games exiting in both orders.
11. Inspect an existing independently authorized reversible Rig transaction and its verified restoration. No tuning or forced eligibility. Any new physical change requires explicit approval.
12. On a disposable test instance with authorization, interrupt APX during startup and restoration. Reopen Studio recovery, verify no recording or permission replay and inspect every unresolved state.

Remaining gates are SSD reconciliation, authentic measurement evidence, green full-suite validation and supervised Windows sign-off. No deployment, remote update, paid service activation or LIB-005 work.
