# APX-LIB-006 · Game Library production readiness

19 December 2026 · Windows · base e83b2cc · **Blocked for release**. All 88 existing Windows changes compared byte-for-byte with the recovery copy. Local validation only.

## Feature and evidence matrix

| Area | Classification | Evidence and limits |
|---|---|---|
| Onboarding | Automatically validated | Independent local discovery, tracking and recap choices. Decline or continue without granting optional access. Notices depend on a tracked finish. No recording or tuning grant. |
| Library and Hubs | Implemented | Banner, search, shelves, cards, favorites, collections, artwork fallback, menu, loading, empty and error states. Technical controls stay in management. Added focus treatment and clearer launch and recap copy. |
| Personalization | Partially supported | Competitive, Casual, Hybrid and Customize, sizes, list, artwork, banner, shelf ordering and visibility, recap widgets use saved settings. Full cross-restart permutation testing remains open. |
| Discovery to exit | Automatically validated | Synthetic secondary-drive Steam metadata through progressive registration, preferred Play Only, launcher wait, exact process, tracking, exit and history. No real launcher in fixture. |
| Process matching | Physically validated | Only the earlier Aimlabs PID and start identity. Extended status failed on that build. |
| Launch lifecycle | Automatically validated | Existing duplicate, adapter failure, missing file, restart and authorization checks plus long-running observation renewal with tracking disabled. Exit alone cannot prove a crash. |
| Journal | Automatically validated | Opt-in, simultaneous activity, interruption, duration, persistence, deletion, retention, comparison and export guards. Missing performance and recording evidence stays unavailable. |
| Protected integrations | Blocked | Real media ownership, voice, frame evidence, recap delivery and verified restoration require supervision. |
| Accessibility | Partially supported | Electron focus, label, Shift+F10 menu, reduced-motion emulation and 125% zoom. Human screen-reader, contrast/readability, Windows scaling and multi-monitor checks outstanding. |
| Arbitrary launcher protocols and implicit automation | Unsupported | No inferred launch or configuration grants. |

## Windows compatibility

| Source | Discovery | Execution |
|---|---|---|
| Steam | Library folders and manifests including additional drives | Validated numeric Steam URI and registered installation. Eligible Play Only skips the extra prompt. |
| Epic | Local manifests | No native launch adapter |
| Ubisoft and Riot | Partial default folder or known executable checks, review uncertain matches | No native adapter |
| EA, Battle.net, Xbox, GOG, Rockstar, Minecraft launcher | Dedicated inventory unsupported | No native adapter |
| Standalone and custom folders | Approved scans or secondary registration, review ambiguity | Validated standalone executable with no launcher association, subject to authorization |

Discovery and launch eligibility remain separate. Preserve exclusions and defer intensive checks under protected loads. Reuse installation identity and bindings to avoid duplicates. Rebind only safe missing auto profiles. Review ambiguous moves or customized profiles. A live process alone cannot authorize automation. Real relocated installs, uncommon paths and external title coverage remain partial.

## Privacy and integration contracts

Use registry.library with readDevice and readPrefs for Home shelves and Navigation destinations. Pass the resolved tile ID to Game Hub and keep profile and locationKey for the chosen installation. Use preferred and the existing launch service for Play. Consume existing activity status and the session list only with appropriate access. Use the preferences-only bridge for onboarding. Dispose subscriptions on unmount. No new scanner, telemetry stream or navigation implementation.

Rig profiles provide installation identity. Launch profiles and session rows retain device associations. Studio media and Rig receipts require matching evidence and permissions. Intel, Gameplay Analysis and Social must use available title mappings and explicit sharing choices. Missing mappings stay unavailable. Cross-module identity on every real title has not been demonstrated. Never expose paths or journal contents in public navigation or social payloads.

Reviewed main-frame IPC, executable checks, authorization scope and local records. Folder reveal checks the resolved parent and window focus. Discovery subscription cleanup handles failure. Tracking defaults off. Invalid journal dates prevent reads and writes while preserving the original. Retention warns on affected rows. Export selects fields, omits device bindings and defaults notes off. Path masking cannot guarantee anonymity of arbitrary opt-in text. Review exports before sharing. No independent security certification.

## Validation

472/472 passed, zero failed, skipped or cancelled (468 existing plus four new). Run node --experimental-strip-types --test --test-concurrency=3 tests/*.test.ts tests/*.test.mjs. New coverage includes the Steam journey, four-hour boundary, export privacy and malformed dates. Separate database isolation rerun 12/12 (intel-db, intel-integrity, intel-patch-db), included in total. Desktop and frontend TypeScript and strict Ask Intel handler check passed. No new Library server handler. Frontend production build and Electron bundle passed.

Interactive isolated Electron suite passed via node scripts/library-ui.mjs. Its --screenshots run passed 800×600, 1280×720, 1920×1080 and 2560×1440 without horizontal overflow. 1280×720 at 125% yielded 1024 CSS pixels. Focus and media emulation were confined to the fixture. No physical display claims.

## Resource observations

Synthetic --resources run, four Electron processes. Summed app metrics for the entire fixture. Intervals include scripted waits. Mock discovery measures presentation cost only. Working sets can double-count shared pages.

| Phase | Interval ms | CPU % | Working set MiB |
|---|---:|---:|---:|
| Startup |579|1.482|499.45|
| Initial results and artwork |619|6.227|558.06|
| Incremental refresh |419|0.343|559.41|
| Idle browsing |2507|0.059|553.73|
| Artwork redisplay and dialog |809|0.750|560.89|
| Hub |602|1.302|566.37|
| Sessions view |495|0.184|566.82|
| Minimized |2013|0.334|568.52|

Synthetic scripts/session-cost.mjs wrote 200 journal rows in 1008 ms wall, 672 ms CPU, RSS delta +5,455,872 bytes, final file 73,895 bytes. File size does not measure disk throughput. No isolated GPU or disk counters, large-history load, native scan cost or long-duration leak conclusion.

Earlier physical APX tree with Aimlabs present, 11 processes, 6.012 s sample, 0.78125 CPU seconds (0.812% host normalized), 719.97 MiB summed working set. A separate instantaneous GPU engine and aggregate I/O rate sample read zero. Neither establishes zero cost. Gameplay versus menu unknown. No comparable closed baseline, confirmed active gameplay measurement or performance claim.

## LIB-006 follow-up · 19 December 2026

Keep gates 1–2 credited. Gate 3 failed on the earlier dcbb774 build. The existing Steam Aimlabs request (714010) reached confirmed process status after 15.431 s. The executable path and Windows creation time matched PID 25216 (start epoch ms 1797702414383). At 16:45:09 -05:00 APX showed running with no changes or capture attached. At 16:47:07 Windows still showed the identical process but APX had ended observation at 1797716815555, 14,400,446 ms after confirmation. The two earlier cancellations do not establish duplicate prevention. No gameplay state inferred.

LIB-006 renews observation on matching live samples. Synthetic long-session and exit checks pass. Physical retest deferred by user. No fresh game launch, configuration change or recording. Current build has 0 new physical passes, 0 new failures and 10 deferred checks (3–12). Keep hardware automation locked.

At supervised gate 3, use a clean test profile. Check independent decline and opt-in, progressive discovery, Play Only, launcher wait, PID, duplicate block, extended observation across four hours, exit, local history, recap and restart. Repeat with tracking off and verify no new rows. Verify externally started games separately. For gates 4–12 associate only authorized evidence with that same session and compare pre-session and restored values. Obtain separate permission before each launch, recording and physical change. Preserve the combined workload procedure in the acceptance checklist.

Mandatory blockers are supervised gates 3–12, including protected workloads, interruption recovery and restoration, plus real discovery, session and gameplay overhead evidence. Complete accessibility and customization restart checks before sign-off. Optional improvements include broader launcher adapters and longer profiling runs. See [Windows acceptance](apx-game-library-windows-acceptance.md).
