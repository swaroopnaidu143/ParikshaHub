# Progress

## December 20, 2026 closeout

Resumed `parikshahub-stable` at port 8113 with Compose `start` on the existing containers. Four dependencies had exited. After PostgreSQL and RabbitMQ recovered, the portal and `/readyz` returned HTTP 200. All 15 containers ran, 14 with healthy Docker checks plus the MinIO HTTP readiness probe. Docker Desktop and Linux Engine responded. The saved checkpoint was `d1bf2a9`.

The 18 scenario reports, ten invariant results, scanner fault evidence, correlation trace and load measurements were preserved. Routine Vitest passed 13/13, lint and type checking passed, and the stable production build evidence was retained.

The live I4 URL is now set through an API-specific environment variable. A run reached the assertions but hit HTTP 500 during PostgreSQL recovery. A retry passed the same seed `20261220` with all eight generated sequences, unchanged canonical sheet identity, 15 sheets and 72 score rows.

Later browser rehearsals observed transient HTTP 503s. Docker reported that RabbitMQ had exited with code 137 and `OOMKilled=true`. The existing broker container was started in place. Live worker recovery had already completed an eight-card batch and the plain invariant checker passed after recovery.

After broker recovery, both fixture-backed Playwright workflows passed. Together with the earlier portal workflows, the closeout passed all four browser workflows. The final Scenario 4 rehearsal observed a real worker replacement, eight durable output rows and all ten invariant checks.

```powershell
$env:PARIKSHA_API_URL = 'http://localhost:8113'
$env:I4_FIXTURE = 'reports/assessment/final-verified-2026-12-20/scanning-hub-fixture.json'
$env:I4_SEED = '20261220'
$env:EVIDENCE_DIR = 'reports/assessment/final-verified-2026-12-20'
npm.cmd run test:live:i4
```

See [final report](FINAL_REPORT.md), [compliance audit](COMPLIANCE_AUDIT.md) and [demo script](DEMO_SCRIPT.md). The earlier entries below describe prior checkpoints and outages.


## December 19, 2026

| Milestone | Verification |
| --- | --- |
| Phase 0 requirements | The 14 engineering decisions, architecture ADR and traceability are committed. The final verification prompt now supplies the authoritative 18 scenario definitions. The earlier verification below remains historical baseline evidence. |
| Foundation | A fresh Compose project built from the pinned lockfile and started 13 containers. Both migrations applied across six service databases. The cross-service CONNECT check returned zero grants. |
| Applications and payments | Live tests passed for application isolation, private photo access, a lost charge response, conflicting and duplicate callbacks, automatic reconciliation, concurrent retries and fee waiver. |
| Allocation and admit cards | Live tests passed for preference, capacity and accommodation waitlists, deterministic reruns, centre relocation and revoked cards. The current card downloaded as a one-page A4 PDF and rendered successfully in Poppler. |
| Examination | Live tests passed for out-of-order attendance, duplicate scans, review, one upheld refund after a lost response, final-key scoring and lineage. |
| Results and delivery | Live tests passed for scheduled visibility, sealed scoring, immutable revision history, selection revocation, silent SMS fallback and a signed department webhook with a recovered receipt. |
| Recovery and audit | Docker stopped and restarted the allocation worker. A confirmed queued request and its replay produced one inbox effect. Live audits included examination fee and refund counts, active seats, score lineage, publication, notifications and access checks against three existing private resources. |
| Browser and load | Eight Vitest checks and three Playwright workflows passed. The walkthrough was captured locally. A 2,000-request authenticated result test returned 2,000 successful responses at 47.64 requests/s with a 1,437.51 ms p95. |

The verified implementation is committed as `8b0f204`. The primary demo stack runs on port 8097. See the [verification evidence](../reports/verification/README.md), [load results](../reports/load-tests/README.md), and [traceability matrix](TRACEABILITY.md). The official run is tracked in the [current scenario matrix](TRACEABILITY.md).

## Official scenario verification and closeout

The final prompt supplied the authoritative scenario definitions. The isolated full run recorded **18/18 PASS**. A separate clone at commit `3492e313343d2d6a4870254c7b590061e5ecdea7` completed the Docker-only runner for all 18 scenarios. The clean-clone proof, per-scenario JSON, final container snapshot and command are in [assessment/clean-clone](../reports/assessment/clean-clone/acceptance.md). Scenarios 4 and 11 were rerun after adding persisted-checkpoint recovery timing; both passed, with observed local recovery durations of 29.530 s and 16.761 s respectively.

The latest live audit reports **10/10 invariants PASS**. Framework verification comprises 13 Vitest checks and 3 Playwright workflows. The fresh clone also passed lint, both TypeScript projects, Vitest and production build. A container-only Vitest attempt initially failed because the production gateway is read-only and Vite writes a temporary config bundle; running that verification process as container root passed without changing the runtime image or host project.

A one-time timing rerun against an already-mutated database correctly hit the publication barrier for an older synthetic candidate with incomplete attendance. The scoring recovery metric was then measured on a freshly migrated isolated database. Fresh named volumes are required for independent reruns. The original demo at port 8097 was not stopped or modified; the isolated final verification site is at port 8108.

Measured result reads: 2,000/2,000 HTTP 200 at 54.05 requests/s (p95 1,377.09 ms) on the repeat run; 500/500 HTTP 200 at 28.12 requests/s while Examination and Scoring were stopped. See [the final report](FINAL_REPORT.md) and [traceability](TRACEABILITY.md).

The final security-pattern scan found no likely key/token formats. package-lock.json, the Prisma schema and migration are present. Source history is preserved; all changes are local and have not been pushed.

## Stable runtime recovery checkpoint — December 20, 2026

**Runtime restored and retained:** Docker Desktop/WSL was restarted after explicit user authorization. Evidence in [recovery diagnosis](../reports/assessment/recovery-diagnosis.md) attributes the outage to a Docker VM global OOM (the killed container process was not confirmed as PostgreSQL), followed by containerd/API proxy timeouts. Five redundant ParikshaHub Compose projects were stopped without removing containers' volumes; unrelated QualityOpsAI and FinGuard projects were left running. A single capped Compose project, `parikshahub-stable`, is healthy on port 8113. Its 15 containers reported healthy, and frontend, `/readyz`, PostgreSQL service databases, RabbitMQ, Redis and MinIO were checked. Candidate demo login succeeded. Do not run `down -v` or remove volumes.

The post-fix local production build, lint and typecheck passed. Against this latest stable deployment, all 18 scenario bodies passed and the end-to-end correlation trace passed. Evidence and fixtures are in [final-verified-2026-12-20](../reports/assessment/final-verified-2026-12-20/). The live invariant audit passed 10/10. The scanner CLI passed both interrupted/resumable duplicate upload and configured failure-injection runs. Correlation fixes in `services/simulator/routes.ts` propagate the incoming ID through payment callbacks and SMS delivery; `services/results/routes.ts` carries it through final-run checks and publication sealing. Existing valid load measurements are retained; no load test was repeated.

**Unfinished at this checkpoint:** live randomized I4 fast-check verification did not reach a property assertion. Vitest setup failed parsing a URL ending in `//api/application/login` despite the runner command setting `BASE_URL`; diagnose the test environment/base URL resolution and then run the actual DB-backed property suite. Do not count this as I4 randomized verification. The current 18 scenario and invariant evidence remains valid for the stable image. Playwright was not rerun against this final image. The existing 40.92-second walkthrough is incomplete for submission; candidate still needs to record the full narrated 2:30–3:00 walkthrough and upload it. Final compliance/final-report/README runtime text still reflects the earlier outage in places and needs a concise factual update after resuming.

**Resume without restarting or reseeding the working deployment:**

```powershell
Set-Location C:\Users\local-user\ParikshaHub
docker compose -p parikshahub-stable ps
curl.exe -fsS http://localhost:8113/readyz
```

Run the outstanding I4 property verification with deterministic evidence output:

```powershell
$env:BASE_URL = 'http://localhost:8113'
$env:I4_FIXTURE = 'reports/assessment/final-verified-2026-12-20/scanning-hub-fixture.json'
$env:I4_SEED = '20261220'
npm.cmd run test:live:i4
```

Then run only the remaining focused checks against the stable stack and save outputs under `reports/assessment/final-verified-2026-12-20/`:

```powershell
$env:BASE_URL = 'http://localhost:8113'
$env:EVIDENCE_DIR = 'reports/assessment/final-verified-2026-12-20'
npm.cmd run test:e2e
npm.cmd run invariants:check
npm.cmd run scenario:all
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run build
```

The full scenario run mutates assessment state; use a separate fresh Compose project with a distinct project name and port if a clean rerun is required, and preserve existing volumes. Do not rerun expensive load tests unless code affecting result reads changes. After verification, update `README.md`, `docs/COMPLIANCE_AUDIT.md`, `docs/FINAL_REPORT.md` and this file; inspect `git status`, commit the verified checkpoint, and leave remote push/video upload for the candidate.

## Updated traceability and scanner work — December 19, 2026

Added a standalone scanning-hub CLI in `simulators/scanning-hub.mjs` with generated PNG fixtures, resumable chunk upload, duplicate batch replay, corrupt image selection, and deterministic interruption/failure switches. Added a live fast-check I4 suite in `tests/live/i4-ingestion.test.ts`; it generates retry/replay/scoring action sequences and checks canonical sheet and score identity against the real API/DB. The suite exists but was not executed because the latest Compose API became unavailable.

Added event correlation metadata to durable inbox rows, migration `202612190002_inbox_trace`, an authenticated gateway inbox inspection route, and a runner assertion spanning service outboxes, consumer inboxes and durable jobs. OpenAPI was regenerated. Source lint passed; updated Docker production build completed backend TypeScript and frontend production compilation. `npm.cmd test` passed 13 tests across five files. The separate live property suite, Playwright on the changed image and the latest correlation trace remain unverified.

An isolated project `parikshahub-final` was built at port 8113. All migrations applied and services initially reported healthy. During the scenario attempt PostgreSQL entered crash recovery; runner logins returned 500 and a retry timed out. Current endpoint status was not healthy/reachable at the end of this turn. No old volume or source history was deleted. Earlier 18/18 scenario and 10/10 invariant evidence remains historical for the pre-inbox-migration build; see `docs/FINAL_REPORT.md` for exact latest status and retained local performance evidence.

## Runtime root cause and recovery attempt — December 20, 2026

Docker Desktop VM logs confirm a WSL global OOM at 18:37:49Z, killing a container process (`MainThread`, container cgroup ID recorded in `reports/assessment/recovery-diagnosis.md`). Containerd then recorded `context deadline exceeded`/inactive streams and the Docker API proxy timed out on `/containers/json` and `/images/json`. Host CPU measured 98–100%; available memory varied from 718 MiB to 2.1 GiB. C: had 251.8 GiB free, ruling out host disk exhaustion. PostgreSQL had logged unclean shutdown and automatic recovery, then became ready; the OOM victim cannot be confirmed as PostgreSQL itself.

Docker CLI `ps`, inspect and project stop/kill calls hung after `docker info` returned. Stopped no global Docker/WSL service and did not remove any volumes because that could affect unrelated work. Added Compose memory ceilings (~6 GiB maximum for one full stack) and expanded PostgreSQL readiness to confirm all six owned databases. `docker compose config --quiet` passed; runtime limits remain unverified. Preserved the prior documented 18/18 clean-clone commit on local branch `assessment-strong-baseline` at `3492e313343d2d6a4870254c7b590061e5ecdea7`, leaving current source on `master`. No local URL is currently verified responding.

Inspected `reports/assessment/walkthrough.webm` with frame sampling: 40.92 seconds, architecture, candidate application/admit-card, worker kill/replacement and invariant list are visible. It does not show a published result or queue trace and has no narration. `docs/DEMO_SCRIPT.md` now gives an exact 2:30–3:00 recording sequence. Candidate-hosted video remains a manual submission requirement.

## Final compliance audit — December 19, 2026

Added [the final compliance matrix](COMPLIANCE_AUDIT.md), expanded solution verification/limitations, completed the implemented event catalogue, and added the missing application session inspection route to OpenAPI. Persisted allocation, card and scan batch jobs now carry the originating correlation ID. `npm.cmd run lint`, `npm.cmd run typecheck`, `node scripts/openapi.mjs`, OpenAPI parse/path check and `git diff --check` passed. The host Vitest retry outside the sandbox reported 8 passed, 2 timed out and 3 skipped: the 5-second fast-check budgets expired under this host run, and HTTP setup exceeded its 10-second hook budget. Historical clean-clone Docker evidence remains 13/13 passed; no Docker-backed rerun was possible in this review because access to the Docker engine pipe was denied. The compliance matrix records remaining PARTIAL items; no push or external upload occurred.
