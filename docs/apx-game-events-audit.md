# APX Studio Game Events: architecture audit

## Existing APX pieces

| Area | Existing behavior | Event work that can reuse it |
| --- | --- | --- |
| Browser recording | `src/studio/browserStudio.ts` uses the user-approved display picker and `MediaRecorder`; encoded chunks are stored in IndexedDB. | Recording session IDs and local recording-relative markers. |
| Replay buffer | The same encoded browser chunks rotate through a bounded time window; Save replay copies the retained chunks to a local recording. | A future adapter can request replay clips without adding an encoder, but post-event waiting and event-triggered replay saving are not implemented. |
| Manual highlights | Manual Mark writes an integer recording-relative second to the recording metadata. | It now writes a normalized, local `manual_highlight` event alongside the existing timestamp so the current editor/library path remains compatible. |
| Electron capture | `electron/studio/StudioManager.ts` reports `engineAvailable: false`; the desktop bridge rejects recording, marker and replay actions. | No native event capture path is available to attach to. |
| Studio editor/library | `StudioVideoEditor` snaps to manual timestamp markers; the browser recording library can open those recordings in the editor. | Event marker records are passed to the editor and their type is shown beside the timestamp. Existing timeline marker snapping still uses the timestamp list. |
| Game selection | `GameSwitcher` / `AppState` hold the user's selected game. They do not detect the foreground game or inspect a running process. | Manual events retain the selected APX game label; this is not evidence that the game was running. |
| Clips | APX Clips handles deliberate uploads. | It is not a local replay-buffer or automatic highlight engine. |
| Team / voice | Teams has roster and scrim data; voice uses LiveKit. | There is no shared recording-session/VOD timeline, synchronized capture clock, or consented multi-POV marker store in this build. No team event metadata is shared. |
| Persistence/security | Studio recording content and metadata are local to the browser origin; desktop settings are in the per-user app data directory. No Studio event table or RLS policy exists. | Event settings and markers stay local. No database migration is needed or added for this foundation. |

## Implemented foundation

- `src/studio/gameEvents.ts` defines the normalized event record, the adapter descriptor/connection contract, a registry, event validation, bounded metadata validation, a 256-event default queue, deduplication memory, monotonic ordering and opt-in per-key cooldowns.
- Manual Mark persists a `manual_highlight` event in the same IndexedDB recording record as the existing highlight second. It includes the selected game, current APX user ID when signed in (otherwise the local-only identifier), recording ID, monotonic time, recording-relative time, source and user-marked verification. Match, round, map and team IDs remain null because APX does not know them.
- Existing `highlights:number[]` remains intact for timeline snapping and older recordings. New editor assets can carry the typed marker records too.
- Per-game event preferences normalize to disabled, no selected event types, bounded durations, and bounded local clip/storage limits. They are stored in the existing local Studio settings formats (browser local storage / desktop settings file). This build does not activate automatic capture.
- Studio settings show the honest provider state per catalog game. Only verified, implemented event types would be presented as available options; currently there are none.
- Synthetic event-shaped records are used only by unit tests. No simulated event source is wired into the product UI.

## Provider audit (5 December 2026)

| Game | Finding | APX state |
| --- | --- | --- |
| Rainbow Six Siege | Ubisoft's Data Peek describes sample historical/seasonal match and round statistics, including kills, deaths and round outcomes. It is not a public live player event stream. | Prioritized target, but unavailable until Ubisoft documents or authorizes a real-time player event source. No Siege event types are enabled. |
| Counter-Strike 2 | Valve release notes refer to Game State Integration (GSI) output. That is a plausible opt-in local integration candidate, but APX has not validated current fields, event granularity, or tournament/competitive compatibility. | Candidate only; no APX listener or event types. |
| Apex Legends | EA documents LiveAPI 2.0 with WebSocket/protobuf and says its event schema/technical docs ship in the installed game. Later patch notes document new event messages, WSS and a configurable broadcast delay; legacy file output was being retired. | Strongest official real-time candidate found, but APX has not inspected the local protocol files, implemented a client, or validated safe event mapping. Not enabled. |
| VALORANT | Riot's documented match endpoints return a match by ID/matchlists; the portal also requires product registration and user opt-in for applicable player data, and disallows real-time information that changes in-game behavior. | No live capture adapter. Historical/post-match API data is not used as a live trigger. |
| Fortnite | Epic's public Data API covers aggregated island metrics over 10-minute/hour/day windows. Creative/UEFN Analytics devices are creator-island instruments and deliver data to Creator Portal, not an external player's live Battle Royale feed. | No player event adapter. |
| Call of Duty, Overwatch 2, Roblox, Rocket League, PUBG, The Finals, FragPunk, League of Legends and Dota 2 | No APX-verified documented real-time player event source was found in this pass. | Unavailable; manual Mark remains independent. |

Sources reviewed:

- [Ubisoft Rainbow Six Siege Data Peek](https://www.ubisoft.com/en-us/game/rainbow-six/siege/news-updates/2fQ8bGRr6SlS7B4u5jpVt1/introduction-to-the-data-peek-velvet-shell-statistics)
- [Valve Counter-Strike 2 update mentioning GSI output](https://store.steampowered.com/news/app/730/view/687522235410286587)
- [EA Apex LiveAPI 2.0 announcement](https://www.ea.com/seed/news/revelry-patch-notes)
- [EA Apex LiveAPI WebSocket and event documentation updates](https://www.ea.com/en-gb/playtesting/news/arsenal-patch-notes)
- [Riot VALORANT developer policy and API endpoints](https://developer.riotgames.com/docs/valorant)
- [Epic Fortnite Data API scope and reporting periods](https://dev.epicgames.com/documentation/fortnite/using-fortnite-data-api-in-fortnite)
- [Epic UEFN Analytics device scope](https://dev.epicgames.com/documentation/en-us/fortnite/using-analytics-in-unreal-editor-for-fortnite)

## Not implemented / not validated

- No real gameplay adapter is registered. Siege is unavailable; CS2 and Apex are candidates only. No game event is reported as detected.
- No automatic pre/post event replay save, overlap merging, clip quota enforcement, event notifications, overlay display, per-event editor actions, or event-specific user controls are active.
- No live notifications are shown; no game focus is taken.
- There are no map/round/match identity, opening kill, ace, clutch, or objective derivations.
- No team session marker sharing, clock offset estimation, multi-POV alignment, coach annotations, consent workflow, or team VOD permissions are implemented.
- Native capture is unavailable, so no game integration can be verified against the actual packaged APX Desktop recorder in this environment.
- No gameplay FPS/frame-time/CPU/GPU/memory/frame-drop benchmark was run. There was no game capture provider to benchmark. No performance claim is made.
- No real match, provider disconnect, incomplete replay, storage exhaustion or long-session recovery test was run. Existing browser capture/replay behavior is unchanged apart from marker metadata.

The next sound implementation step is to choose an authorized source. For the requested Siege-first path, that requires an official/authorized real-time event interface. If that remains unavailable, Apex LiveAPI is the clearest documented candidate, but its installed-game protocol files and current permitted event subset must be reviewed before an APX adapter is written.
