# Candidate walkthrough recording plan (2:45–3:00)

The existing 40.92-second WebM is only a short preview. It shows the architecture card, an application/admit-card view, Scenario 4 worker progress changing from 2/8 to 8/8 with a new container instance, and I1–I10 output. It has no audio and does not show a published result or queue trace. Record a new take after the full verification stack is stable; do not describe unverified results as current.

## Prepare an isolated demo stack

Use a free port and fresh project so prior synthetic data does not block publication. Run these from the repository root in PowerShell:

```powershell
$env:WEB_PORT='8107'
$env:PARIKSHA_IMAGE='parikshahub-demo:local'
docker compose -p parikshahub-demo -f docker-compose.yml -f docker-compose.assessment.yml up -d --build --wait
$env:BASE_URL='http://localhost:8107'
$env:ASSESSMENT_PROJECT='parikshahub-demo'
$env:EVIDENCE_DIR='reports/assessment/demo-run'
$env:CORRELATION_ID='pariksha-demo-20261220'
$env:WALKTHROUGH_FIXTURE='reports/assessment/demo-run/walkthrough-fixture.json'
$env:ASSESSMENT_WALKTHROUGH='reports/assessment/demo-run/assessment-walkthrough-fixture.json'
```

Run candidate lifecycle, worker recovery, trace and invariant checks. Scenario 10 creates a synthetic candidate journey and publishes the result. Scenario 4 uses a real Docker worker termination/restart. Stop and restart the stack between independent mutations if a fresh database is needed.

```powershell
npm.cmd run scenario -- 10
npm.cmd run scenario -- 4
npm.cmd run invariants:check
Get-Content reports/assessment/demo-run/correlation-trace.json
Get-Content reports/assessment/demo-run/scenario-04.json
```

The full suite, including the scoring outage and remaining scenarios, is:

```powershell
npm.cmd run scenario:all
npm.cmd run test:live:i4
npm.cmd run test:e2e
```

Do not run the full suite over a previously mutated global roster; use a fresh Compose project/volume. For a separate scanner upload demonstration, after a passing scenario has generated the fixture:

```powershell
npm.cmd run scanning-hub -- --fixture reports/assessment/demo-run/scanning-hub-fixture.json --chunk-bytes 512 --interrupt-at 1300 --fail-every 3 --duplicate-batches 2 --seed 20261220
```

Use `npm.cmd` if PowerShell blocks the npm shim. Do not change machine execution policy.

## Narration and timing

| Time | Narration and screen |
| --- | --- |
| 0:00–0:25 | “ParikshaHub separates applications/payments, allocation/admit cards, examination/scoring, result snapshots, and notifications. Each service owns its database. RabbitMQ carries versioned events; transactional outboxes, inbox dedupe and resumable jobs preserve work.” Show the architecture slide and Compose services. |
| 0:25–1:15 | “This synthetic candidate submitted an application, obtained a fee-waiver decision, received a seat, and was issued a QR admit card. Attendance and the scanned sheet entered the examination workflow. The final key was scored and the result snapshot became visible at its release time.” Show the candidate portal, published result and `scenario-10.json`. |
| 1:15–1:40 | “The same correlation ID follows the request into the outbox, consumer inboxes and durable worker jobs. This trace lists the event and job identifiers observed by the services.” Show `correlation-trace.json`; point to event IDs and matching correlation IDs. |
| 1:40–2:25 | “Now Scenario 4 starts an eight-card batch. The runner kills a real worker after durable progress, and Compose restarts it. The replacement resumes from persisted state; the final check confirms all cards exactly once.” Run or show the live `scenario-04.json`, worker container restart and batch progress. |
| 2:25–2:50 | “Finally, the audit checks charges/refunds, capacity, seats, sheets, provenance, publication, immutable revisions, revocation, notifications and candidate privacy.” Show `npm.cmd run invariants:check` output and latest scenario summary. State local load results separately from production targets. |

Keep the complete recording under three minutes. Use synthetic accounts only. The candidate should upload the finished recording to Drive or Loom and add the view-only link to the submission; this project has not uploaded or fabricated a video.
