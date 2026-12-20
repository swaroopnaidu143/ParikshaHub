# Walkthrough recording script

Target 2:45–2:55. Use the saved local assessment data at http://localhost:8113 and keep a terminal and browser visible. The walkthrough account is `fixture-0-6f9208ec@demo.pariksha.test` with password `ParikshaDemo2026!`.

## Set up from the repository root

```powershell
docker compose -p parikshahub-stable ps --all
curl.exe -fsS http://localhost:8113/readyz
$env:BASE_URL = 'http://localhost:8113'
$env:PLAYWRIGHT_CHANNEL = 'chrome'
$env:ASSESSMENT_WALKTHROUGH = 'reports/assessment/final-verified-2026-12-20/assessment-walkthrough-fixture.json'
$trace = Get-Content reports/assessment/final-verified-2026-12-20/correlation-trace.json -Raw | ConvertFrom-Json
$trace.events | Select-Object type, producer, correlationId, consumedBy | Format-Table -AutoSize
$trace.jobs | Format-Table kind, id, correlationId, status
```

If Compose shows an exited service, run `docker compose -p parikshahub-stable start --wait --wait-timeout 360` and confirm that candidate sign-in works before recording. The broker can take several minutes to recover previously persisted queues.

Open the [architecture diagram](ARCHITECTURE.md) in a Markdown preview with Mermaid support. Open the candidate portal and sign in before the take. Identify the application and fee status, the admit card and its verification link, and the published result with normalised marks, merit rank and revision history. Keep the trace output available in a second terminal. Use the live browser verifier for Scenario 4 against the populated roster so the existing result stays available. The test starts a fresh card batch, requests a real worker kill after the second committed card, polls to completion, verifies distinct worker identities and unique card output, then checks the live invariants.

```powershell
npm.cmd run test:e2e -- assessment-walkthrough --headed
```

The browser opens on an architecture slide, signs in as the saved candidate and downloads the PDF, then shows the batch cursor and worker identities. The final slide shows the invariant checks. Repeat the command for another rehearsal. It creates a fresh card batch using the existing credentials. One verified run took about two minutes including browser setup and the presentation pauses. Start the command by 0:25 in the recording and switch between the running test, the candidate portal and the trace. Run `docker compose -p parikshahub-stable ps admit-card-worker` in a second terminal if you need to show the worker process following recovery.

## Record and narrate

| Time | Screen and narration |
| --- | --- |
| 0:00–0:30 | Show the architecture diagram, then start the headed Scenario 4 command by 0:25. “ParikshaHub takes a paper exam from application to a published selection. The gateway sends traffic to services with separately owned PostgreSQL databases. RabbitMQ carries the events between them. The services process cards, scans, scoring and notifications. Files live in private object storage. The result service serves published snapshots even when scoring is offline.” |
| 0:30–1:05 | Show the candidate application, fee waiver, admit card, QR verification and result. “This candidate's application received a fee waiver. The allocation worker assigned an accessible seat. Here's the generated admit card and the verification screen it links to. After attendance and sheet ingestion, the scoring worker used the final key. The result is now visible with a merit rank and a revision history the candidate can open.” |
| 1:05–1:28 | Show the terminal trace. “These are recorded events and consumer receipts from the run that created this candidate. Follow the correlation ID across application, allocation, examination and results. The same ID is present on durable jobs, so we can follow work across an HTTP request, a queue and the worker that processes it.” |
| 1:28–2:30 | Switch to the live Scenario 4 window or its terminal output. “The card recovery drill is running on the existing roster. The batch records progress as it writes each card. At the second committed card the worker process receives SIGKILL. Docker restarts the worker, and this screen polls the real batch. Watch the killed and current instance IDs and the cursor. The replacement reads the SQL checkpoint and finishes the remaining credentials. The test checks that every requested card appears once in the batch output.” |
| 2:30–2:55 | Show the invariant slide and passing terminal result. “After recovery the live audit checks money, seat capacity, sheet identity and scoring, publication and revisions, credential revocation, notification deduplication and candidate privacy. This is a scaled-down local run. The repository includes both the failure scenarios and the measured result lookup performance.” |

Record a narrated take, keep it under three minutes and upload it to Google Drive or Loom with view access. Open the link in a private window, add it to the README, and submit the link in the assessment form. The existing short preview is evidence only.
