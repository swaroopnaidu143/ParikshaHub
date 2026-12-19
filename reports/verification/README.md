# Local verification

The final acceptance project used fresh named volumes and an isolated gateway on port 8099. Its `docker compose up -d --build --wait` completed successfully. The final image is also running under the default project on port 8097.

| Evidence | Command or check |
| --- | --- |
| [Fresh stack health and database isolation](compose-health.txt) | Compose health and PostgreSQL CONNECT privilege check across the six service roles |
| [Automated tests](unit-run.txt) | Vitest ran three files and eight tests. The allocation property test generated 300 cases with a fixed seed. |
| [Live scenarios](scenario-run.txt) | `node scenarios/run.mjs` finished in 34.3 seconds on the final clean deployment. |
| [Worker recovery](recovery-run.txt) | `node scenarios/recovery.mjs` stopped the allocation worker, confirmed and replayed an event, restarted the worker and checked its inbox and active allocation effects. |
| [Live invariant audit](invariant-audit.json) | `node scripts/audit.mjs` checked I1 through I10 using service APIs and a scenario fixture with existing private resources. |
| [Browser workflows](browser-run.txt) | Playwright ran candidate registration and application, board slot inspection, and a candidate and department walkthrough with a PDF download. |
| [Walkthrough](walkthrough.webm) | Local Chromium-based Edge recording with the candidate and department workflows. The WebM SHA-256 is `ba056cb5e1a06eb851cbe1c74e96257c6d785c593bc7012ed95374488c0b9a75`. |
| [Dependency advisory counts](dependency-audit.json) | The final npm audit returned zero known findings at execution time. |
| [Scaled result lookup load](../load-tests/result-lookup.json) | The runner recorded throughput, status counts and latency from 2,000 authenticated result requests. |

## Admit card verification

The live workflow fetched the assigned candidate's PDF and verified the PDF header. A second candidate had no access to that card. The walkthrough also downloaded the PDF through the browser. A synthetic card rendered with the same code was opened in Poppler and visually inspected at 100 DPI. It is a one-page A4 PDF with a printable credential, seat, centre, shift and online verification QR code. The live verifier accepted the replacement card and rejected the revoked card.

The original clean-deployment attempt revealed that RabbitMQ's process ping could report ready before its AMQP listener opened. The final deployment checks the listener and retries initial connection failures. The recovery runner also uses an asynchronous Docker subprocess so open HTTP sockets continue processing while Compose stops or starts a worker.
