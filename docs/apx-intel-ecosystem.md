# APX-INT-007 · Ecosystem Intelligence

## Readiness

Local implementation with deterministic summaries in Intel → Ask Intel → Private context. No model processes module data. No deployment, hosted migration, paid processing, publication, release or INT-008 work. No physical hardware, gameplay, media capture or protected-workload continuity was validated.

## Using private context

1. To include device evidence, open a Rig profile, hardware overview, Performance Receipt, Optimization Memory entry, Driver Intelligence inventory, Studio Library, recording or editor project. Select for Ask Intel previews the metadata. Include locally selects the snapshot. Only select your own records. The original device stores do not establish APX account ownership.
2. Open Private context and choose access separately for each module. Access starts disabled. One request is consumed on review. Conversation permission ends on leaving this view or starting another conversation. Persistent read-only permission is local to the device and account. Revocation clears the visible review and removes that module's device selections. Individual snapshots still require selection.
3. Choose records, the catalog game for Intel and preferences, or an exact team name for team access. Review the source list before submitting. The team, game and device records are independent. Only explicitly selected sources enter the review. Select two receipts to compare. A single recording and receipt can be linked manually for one review. To correct a link, change the selection and review again. A manual label cannot establish measured overlap.
4. The five views are Session Debrief, Before You Play, Performance Insights, Continue Improving and Ask Intel About Your Session. Use the private question field for targeted rules such as target achievement, markers or frame drops. The numbered source cards carry timestamps, limitations and workspace links. The private view keeps up to five question labels during the view. Intel chat remains a separate server-backed path. Do not type private device details into cloud chat.

## Coverage

| Integration | Status | Evidence and boundaries |
| --- | --- | --- |
| Gateway and permissions | Implemented | Central registry, owner, scope, freshness, resource and limitation metadata. Explicit request, conversation and persistent access. Checks outside the model. Local selection tested with simulated identifiers. |
| My Rig | Partially implemented | Selected cached hardware and GPU drivers, profile target, last Game Boost state, receipt measurements, action and restoration status, Guard observations, memory eligibility and paired Lab comparison. No automatic device-wide inventory or active diagnostics. |
| Studio | Partially implemented | Selected title, modification time, duration, available marker offsets, available resolution, cached runtime counters, editor name and export state at selection. Modification time cannot establish capture time. Runtime drop counts are not attributed to recordings. No media, paths, audio or historical export ledger. |
| Gameplay Analysis | Unavailable | The checkout exposes sample analyses in src/data/library.ts. No verified user analysis service was found. Sample content, invented coaching assessments and unverified goals are excluded. |
| Game Library | Partially implemented | Canonical Intel catalog IDs, followed state and effective game preferences. Registered profiles and last session information require separate Rig access. No unified installation history, automatic recording association or launching. |
| Teams | Partially implemented | Exact team and user membership lookup through existing authenticated row policies. Role and up to five upcoming scheduled or confirmed scrim times. No notes, opponents, files, messages, announcements, strategies or inferred performance. Hosted access and trial-role tests remain pending. |
| Progression | Partially implemented | Existing caller-scoped economy snapshot and up to six earned achievements. No reward grant, ledger mutation or inference about objectives. Real account validation pending. |
| Intel | Partially implemented | New authenticated intel_brief function reuses existing source authority, live scope and cited patch reader. Up to five headlines and three cited known issues per publication. Published observations may have changed since publication. Positive hosted coverage pending. |
| Session association | Partially implemented | Matching requires shared identifier namespace, game and overlapping intervals. Rig and Studio use separate namespaces. No automatic join from matching times, titles or nearby activity. Manual links are labeled user-provided and ephemeral. |
| Home widgets | Implemented as reusable components | Five views with compact, standard and expanded sizes. Presets order views without granting access. Components take prepared evidence and never load data themselves. No homepage redesign. |
| Physical validation | Unavailable | No claim of measured speedup, input latency, verified live provider accuracy or real workload continuity. |

## Measurement and privacy rules

The gateway projects selected fields from existing services. No new collector, background worker, data mirror, arbitrary file read, command executor or administrative operation. Private questions and selected evidence are excluded from the Ask Intel Edge Function, cloud conversation history and AI providers. Existing APX requests still carry ordinary authentication, the requested catalog game or team filter as applicable. Persistent settings store module names only under the signed-in user's device key. They are an application preference and do not replace server authorization. Original local module stores remain device-scoped.

The in-memory selection list is capped at 16, with 30-minute eligibility checked at access, and a maximum of six included records per review. Snapshot timestamps are historical and must be rechecked in the original module. The most recent answer clears after five minutes or when the interface hides. Sign-out clears the selection cache. Private reviews time out after 12 seconds and stop on cancellation, resource-policy suspension or protected workspace activity. There is no automatic refresh. A module's failure leaves other eligible records usable. Permission changes clear the displayed summary. Module text renders as plain React text. Only fixed internal routes and validated HTTPS source links are exposed.

Receipts use the existing measurements function. The reader requires valid timing, positive finite average FPS, 98–100% coverage, no interruptions or invalid samples and at least 100 intervals. Lab requires accepted runs and at least 1,000 intervals. Comparison requires compatible profiles, game, hardware, recorded conditions, objective, budget and workloads. The historical Lab verdict requires an existing matched pair within a repeated comparison, at least three distinct pairs and finite variability and margin. The reader does not recompute gains from unpaired gameplay or infer a cause from a stutter. Contradictory snapshots, missing conditions or inadequate evidence withhold conclusions. The rules cannot independently audit original telemetry or current machine state.

## Validation

- Fresh full suite passed 390/390. The 381-test baseline and nine additional grouped scenarios ran together. No failures, skips or cancellations.
- Tests cover provider registration, scope expiry, revocation, account isolation, team filtering, device minimization, stale and incomplete data, contradictory pairs, missing measurements, ambiguous associations, corrections, deterministic summaries, navigation, unauthorized actions, cancellation and cleanup.
- PGlite applied the Intel migrations in a disposable database. Anonymous access to intel_brief was denied and authenticated empty coverage stayed empty. Existing isolation tests ran. Team and economy responses were not verified against hosted accounts.
- Desktop type-check, production frontend build, Electron bundle, strict server handler TypeScript check using the existing local Deno declaration and Git whitespace check passed. The frontend retained the LiveKit 583.51 kB chunk warning.
- The Electron fixture harness passed prior Intel flows plus default-off permissions, a one-request review, revocation and all 15 ecosystem widget layouts. Synthetic cards and role fixtures are software tests only.
- Before deployment, separately authorize staging, apply migrations through 20270131000000_intel_brief.sql, verify populated official records, exact team roles and account switching, and exercise real device selections, cancellation, protected activity and navigation on Windows. No server endpoint or hardware safety settings were changed in production.
