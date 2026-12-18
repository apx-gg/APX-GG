# APX-LIB-003 · Individual Game Hubs

18 December 2026 · Local checkpoint based on 6500dbb. No hosted changes, AI activation, game launch or release.

## Access and architecture

Open a game card or choose Open Game Hub on the featured game. A route such as /library?game=cs2&hub=Performance resolves through the current library. The bare game parameter uses the saved default destination. A missing or invalid identity shows an unavailable state. The Library stays mounted while changing hub destinations. Context links supply an account-bound return route. Return to Game Hub restores the destination. Browser history also works. Transient filters and unsaved input can reset on a full module change.

The lazy GameHub component uses the shared registry, launch activity, Play controls, installation preference, Rig snapshot and media binding helpers. HubWidget hosts nine card types. hubData shares each source result across cards, defers optional reads until a destination or explicit request, uses the Intel revision cache with an account key and cancels abandoned Intel requests. Other service promises may finish after navigation. Disposed readers discard those results. Workspace activity, visibility, Gaming Priority and Low Resource gate optional reads. There are no new timers, process collectors, media copies or autoplay previews.

## Destination coverage

|Destination|Available behavior and limitations|
|---|---|
|Overview|Existing artwork, availability, favorite, installation selection, confirmed activity, Play and quick actions. Optional cards stay unloaded until requested or their source is opened. Rig status is a snapshot and does not certify readiness.|
|Performance|Profile and inherited target, preset, reported Boost state, historical receipt measurements and retained Frame Guard events. Optimization Memory summaries and links to existing comparisons, diagnostics, drivers, profile settings and receipt inspection. Historical readings are never labeled live. No optimization is applied.|
|Intel|Existing authorized intel_brief live-publication RPC, source URLs, timestamps, platform, version, known issues and contextual links. Article navigation searches the game feed by title, which may return multiple matches. Inspect exact citations in Intel or use the original source. For You retains account scope. Competitive, Meta and Ask honor build restrictions. No licensed coverage implied.|
|Studio|Ready recordings filtered by explicit link or verified markers and matching capture ID. Shows duration when known, modified date, bytes, highlights and replay clips. Association management stays on device. Studio opens a matching name filter. Editor opens the existing project setup for the selected ready file and still requires user action. No capture or upload.|
|Social|Visible friends with matching interests excluding blocked profiles, direct conversation links, membership-checked teams and up to 50 joined communities before filtering. Exact ID or normalized title matching can omit aliases. Online gameplay presence is unavailable. No inference from profile selection.|
|Improvement|Account- and game-scoped local objectives, preferences and notes with explicit Save. No synthetic analysis, scoring or coaching. Gameplay Analysis remains unavailable.|
|Sessions|Separate process observations, launch attempts and Rig sessions. Duration is the Rig interval. Only gameplay receipts with matching session and profile IDs are linked. No time-window joins, inferred playtime, automatic session media links or generated debriefs. Existing game associations can be reviewed in Studio.|
|Settings|Per-game favorite, artwork, collections, preferred installation, layout and quick actions. Links to original player, Intel, Rig, global notification and Studio settings. Reset restores the hub layout and preferred installation. Artwork resets separately. Module-specific overrides remain managed by their owners.|

Competitive promotes readiness, target, briefing, objectives and sessions. Casual promotes actions, friends, clips and news. Hybrid mixes sources. Customize controls visibility, order, sizes, spacing, default destination and shortcuts. These change presentation only. Layouts and notes use scoped local storage. Artwork and preferred installations remain on device.

## Security and validation

Navigation does not accept launch instructions, local paths or commands. The hub uses the LIB-002 native confirmation and execution boundary. Context links match the signed-in account and fixed hub routes. Studio looks up recordings from its own ready list. Teams checks existing membership. Social reads use the current user's services. Intel uses the authenticated RPC and HTTPS link filtering. No public profile writes or new database permissions. Device Rig and Studio records retain existing Windows-user scope. Local keys separate app preferences, without providing OS-level isolation.

Final full suite 423/423 passed including the 417 baseline, no skips or cancellations. Six added suites exercise canonical routes, malformed return links, cross-account keys, layouts, blocked profiles, profile and receipt joins, launch history, installation selection, simulated media exclusion, missing Intel coverage, unavailable analysis and resource gating. Existing database isolation tests passed. One earlier full run passed 422/423. The existing Rig adaptive fixture expected a gate rejection but received no rejection. The test took 5.16 seconds and reuses timestamped samples subject to a four-second freshness limit. Timing is a plausible contributor, not a confirmed root cause. The unchanged adaptive file passed 7/7 alone and the subsequent complete suite passed. No safety gate or assertion was changed.

Desktop TypeScript, strict Ask handler TypeScript with existing local runtime declarations, frontend production build, Electron bundle, Intel and Library interactive fixtures and whitespace checks passed. The existing large bundle warning includes LiveKit. Run the commands in [LIB-002](apx-game-library-launching.md) through the Library UI step. No additional migrations or live services are required for these fixtures.

The isolated Electron Library harness navigated all eight destinations, checked lazy Studio loading, persisted Casual presentation, returned to the board, switched accounts and exercised simulated pending Play and cleanup. It uses local fixtures, blocked network and background throttling disabled. Final sequential readings across four Electron processes were 328.86 MiB summed working sets and 0.779% summed CPU on the board, then 334.44 MiB and 0.559% after hub interactions. These short samples include harness activity, shared pages and retained allocations. They cannot establish incremental cost, sustained usage, GPU impact or gaming neutrality. No live authenticated cross-module or protected-workload continuity claim.

## Supervised physical checks before further orchestration

1. With the user present, record APX version, launcher state, authorized account, work profile and protected workloads. Follow the [LIB-002 validation procedure](apx-game-library-launching.md) for an explicitly approved installed title.
2. Select the title in Library, verify hero, installation choice, artwork, profile, settings and empty states. Confirm that opening destinations causes no launch or configuration change.
3. After separate permission, press Play, verify the native prompt, observe launcher and game states separately and confirm the exact game process. Return after a normal exit. Check recorded outcome and timestamps without inferring gameplay duration.
4. Inspect matching sessions and receipts in My Rig. Navigate back. Open a known associated recording in Studio and review the editor prompt without creating a copy. Check Intel sources and authorized teams with two accounts. Verify that hidden, blocked and unrelated records remain absent.
5. Repeat with Gaming Priority and Low Resource and authorized voice, screen sharing, recording, replay, finalization, monitoring and recovery workloads. Record frame times, lost frames, process-tree resources and interruptions under matching conditions. Stop if a workload is at risk.

All supervised game and protected-workload scenarios remain pending. Before LIB-004, review these results, resolve recurrent test timing failures and confirm authorization, cancellation and restoration boundaries. LIB-004 has not begun.
