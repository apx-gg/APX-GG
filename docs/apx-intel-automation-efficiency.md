# APX-INT-008 · Automation, efficiency and operational intelligence

Local engineering validation, 17 December 2026. Recovered checkout at 41c45ac before this change. Hosted activation remains blocked.

## Implemented locally

- Migration 20270201000000_intel_operations.sql introduces durable lanes, work records, leases, admission limits, staff controls, notification windows, cache policy and Ask reservation checks. The one-shot scripts/intel/operations.mjs dispatcher reuses the existing feed, deterministic patch, Meta and competition paths. Unchanged feed responses and revisions avoid redundant processing. A verified patch still needs publication approval. Competition fixtures remained pending.
- Source scheduling observes source intervals, consecutive unchanged feed checks, upcoming events, cooldowns and failures. Expired leases are recoverable. Bounded retries, backoff, blocked work, dead letters and operator controls isolate failures. Idempotence protects committed results. A crash after a fetch can still require another fetch.
- IntelPage and OperationsPanel expose staff diagnostics, queue and source status, coverage, usage, cache observations and cost scenarios. Missing provider information remains unknown. Health depends on the last recorded attempt and freshness. A disabled dispatcher makes no checks.
- operations.ts provides scoped revision keys, bounded reuse, expiry and cancellation. PersonalHome, PersonalSettings, MetaWatch, Competitive, PatchPanel and AskIntel integrate scheduling, resource or request controls. Personal notifications use local quiet hours, selected timezone and durable deduplication. Foreground evaluation can defer delivery until the next eligible visit. No external delivery service.
- Ask handler and engine extend request identity, limits and usage accounting. Reservations use the existing database lock with model token and daily/monthly estimated spend checks. Estimates depend on configured rates. Reuse existing user, research and concurrency limits. No provider billing verified. Existing local ecosystem readers and deterministic answers remain the private path. No new private cloud cache or optional module activation.
- Maintenance prunes up to 500 old completed/cancelled jobs and 200 expired conversations per invocation. Review records, original revisions, statistical history and notification receipts remain intact. Measure their growth before setting destructive retention policies.

## Partial coverage and limits

The dispatcher needs an external invocation. Meta and competition require authorized normalized exports where direct access is unavailable. Scheduling uses activity heuristics without a learned cost forecast. Shared revision caching coexists with feature-specific caches and existing widget/library interfaces. No fleet-wide invalidation guarantee. Personalization runs on demand. Existing local summaries cover available evidence only. No new paid summarizer, guaranteed background digest or live AI accuracy validation.

The scenario calculator uses explicit activity, conversation, research, token, cache, article, infrastructure and external-service inputs for 100 to 100,000 users. Daily, monthly and unit projections are hypothetical. Storage, transfer and database work require operator cost inputs within infrastructure estimates. No invented pricing, invoice-grade accounting or provider-specific live rates. Reconcile actual invoices before relying on spend estimates.

## Validation

390/390 before edits. Final 395/395 passed with zero failures, cancellations or skips. Desktop TypeScript, strict Ask handler TypeScript with local runtime declarations, frontend production build, Electron bundle and whitespace checks passed. Vite warned about chunks above 500 kB including LiveKit. Local database tests use disposable PGlite and role switching. They cover denied private reads, authorized controls, job recovery, revisions, retries, notifications and reservations. Full hosted auth, multi-connection locking and production query plans remain unverified.

Reproduce in the recovered environment with Node v26.14.0 and installed dependencies.

~~~sh
node --experimental-strip-types --test tests/*.test.ts tests/*.test.mjs
npm run desktop:check
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --skipLibCheck --strict --allowImportingTsExtensions --target es2023 --module esnext --moduleResolution bundler build/rig-validation/ask-runtime.d.ts supabase/functions/ask-intel/index.ts
npm run build
node scripts/build-electron.mjs
node scripts/intel/validate-evidence.mjs --measure
node --experimental-strip-types scripts/intel/ops-load.mjs
~~~

Handler declarations are a local validation fixture. Repeat with native edge tooling in staging. Interactive Electron fixtures passed for evidence inspection, personalization, widgets, library, Meta charts, competition spoilers, Ask, ecosystem permissions, cost scenarios and unmount. Staff operations against a real backend still need end-to-end testing.

## Synthetic workload

Windows x64, 16 logical processors, single PGlite backend. Zero unexpected errors. 250 feed batches of 20, 100 personalized requests, 500 notification batches with 80,000 candidates, 1,000 cache readers with 999 hits, 1,000 competition validations, 60 statistical batches of 300, 60 simulated conversations and 20 outages. One job winner from 40 contenders. Five admitted and 35 expected denials from 40 budget contenders. Node CPU 485 ms. RSS fell 89 MiB during the sample, which cannot establish savings. [Raw samples and per-workload throughput and p95](apx-intel-operations-samples.json). Single-backend scheduling cannot establish production concurrency or capacity.

## Physically measured component harness

Three separate Windows Electron runs with synthetic UI data. Medians below. CPU sums valid Electron process readings. Startup and warmup readings unavailable due to initialization or invalid values. Working sets include shared pages and retained allocations from preceding phases. Durations include harness waits.

|Phase|Interval ms|CPU %|Working set MiB|
|---|---:|---:|---:|
|Harness startup|140|unavailable|203.8|
|Inactive fixture|1006|0.016|296.2|
|Feed|595|2.441|318.6|
|Widgets|731|0.482|324.2|
|Chart|509|0.780|326.6|
|Competition|866|0.249|331.1|
|Simulated stream|879|0.454|336.1|
|Other interactions|1034|0.371|340.5|
|Minimized|583|0.228|340.7|

Feed median working set was 22.4 MiB above inactive. Sequential phases cannot isolate incremental cost. Remote requests blocked, zero observed HTTP attempts. Actual transfer, GPU load, full APX startup, long-session leaks, gaming, voice, screen sharing, recording, replay, finalization, Rig monitoring, active transactions and restoration under load need physical validation. No performance improvement inferred.

## INT-009 prerequisites and shutdown plan

1. Keep development, staging and production credentials separate. Back up data and test restoration. Apply migrations in order through 20270201000000 only in approved staging. Verify staff roles, service-only grants, tenant isolation, indexes, retention, clocks and concurrent reservation and crash behavior with independent PostgreSQL sessions.
2. Review official source bindings, permissions, rate limits and export provenance. On a trusted server only, supply SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY via secret storage. Optional INTEL_EXPORT_MAP maps authorized source IDs to local normalized exports. Never ship these credentials to Electron.
3. Disable overlapping direct ingestion. After approval enable only reviewed lanes and dispatcher, test one invocation with node --experimental-strip-types scripts/intel/operations.mjs --once on Node 22.18+ and inspect results before considering the commented crontab example. Monitor queue age, failures, lease expiry, stale data, publication delays, authorization changes and spend. Configure alerts and test operator escalation.
4. Leave AI off until provider approval, secrets, pricing, privacy review, model limits, research allowances, daily/monthly caps and outage tests are complete. Validate actual settlement and emergency denial.
5. For shutdown stop invocations, disable dispatch and AI, pause lanes and inspect leased jobs before retry. Revoke compromised credentials. Roll back application and worker together, preserve evidence and reconcile usage and pending work. Restore a tested snapshot in isolation before any approved database recovery. Avoid replaying published revisions or notices.

No hosted migration, scheduler, paid processing, deployment, release or INT-009 work performed.
