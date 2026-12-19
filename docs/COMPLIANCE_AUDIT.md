# Final Algohire compliance audit

Updated 2026-12-19. Local scaled-down verification is allowed. The conservative submission deadline is December 20, 2026 at 5:00 PM IST.

| Requirement | Status | Evidence |
| --- | --- | --- |
| All 18 official scenarios | PARTIAL | Earlier [clean-clone run](../reports/assessment/clean-clone/acceptance.md) recorded 18 PASS. The latest rebuilt image did not complete: PostgreSQL entered automatic recovery and scenario/API requests timed out. See [final report](FINAL_REPORT.md) and `reports/assessment/final-2026-12-20/`. |
| All 10 invariants | PARTIAL | Earlier [live audit](../reports/assessment/invariants.json) reported I1–I10 true. A current audit could not complete after the latest stack became unresponsive. |
| Five external simulators | PARTIAL | Payment, SMS, WhatsApp and department simulators are implemented in [simulator routes](../services/simulator/routes.ts); [scanning-hub CLI](../simulators/scanning-hub.mjs) now creates and uploads resumable image batches with interruption, duplicate and corruption switches. The new CLI's API execution against a stable stack is not verified. |
| Randomized property tests I2, I3 and I4 | PARTIAL | Existing fast-check properties cover I2/I3. The DB-backed [I4 live suite](../tests/live/i4-ingestion.test.ts) was added, but could not run against an available API. |
| Independent service database ownership | PASS (prior evidence) | [PostgreSQL initialization](../infrastructure/postgres/init.sql), service database URLs in [Compose](../docker-compose.yml), and earlier [constraint evidence](../reports/assessment/constraints.txt). |
| Independently scalable workers | PASS (prior evidence) | Separate worker roles in [Compose](../docker-compose.yml); earlier clean-clone scaling and real crash tests in [acceptance evidence](../reports/assessment/clean-clone/acceptance.md). |
| Correlation IDs across requests, events, outbox/inbox, queues and jobs | PARTIAL | Latest rebuilt image includes correlation metadata, inbox migration and authenticated inspection in [gateway](../apps/api-gateway/main.ts), [broker](../packages/event-bus/broker.ts), and [migration](../prisma/migrations/202612190002_inbox_trace/migration.sql). The live end-to-end trace assertion did not complete. |
| Transactional outbox, deduplication, retry and DLQ | PASS (prior evidence) | [Broker](../packages/event-bus/broker.ts), [transactional store](../packages/data/store.ts), and [event operations](events.md); prior scenarios verified duplicates and retry handling. |
| One-command clean-clone startup | PARTIAL | Updated image built and migrations applied with `docker compose up --build --wait`; login/API checks subsequently timed out during/after PostgreSQL recovery. Earlier clean-clone acceptance predates the inbox migration. |
| Actual load evidence and scaling limits | PASS (prior measurements) | Existing JSON measurements and limits in [final report](FINAL_REPORT.md), [load-test notes](../reports/load-tests/README.md), and [operations](operations.md). The latest image was not retested. |
| Required README, solution, OpenAPI, events and operations docs | PASS | [README](../README.md), [solution](solution.md), [OpenAPI](openapi.yaml), [events](events.md), [operations](operations.md). OpenAPI was regenerated after adding inbox trace inspection. |
| AI disclosure and verification methodology | PASS | [Solution](solution.md), [interview guide](INTERVIEW_GUIDE.md), and [final report](FINAL_REPORT.md) state AI assistance, test methods and evidence boundaries. |
| Walkthrough video | PARTIAL | Inspected [40.92-second recording](../reports/assessment/walkthrough.webm): architecture, candidate application/admit card, Scenario 4 kill/restart and invariants are visible. It does not show a published result or event/queue trace, and has no narration. [Demo script](DEMO_SCRIPT.md) supplies a 2:30–3:00 sequence. Candidate recording/hosting remains. |
| No real secrets or personal data | PASS (prior scan) | [Security scan](../reports/assessment/security-scan.txt); new records use synthetic fixtures. No public push or external upload occurred. |

## Latest verification

The updated Docker image completed backend TypeScript compilation, frontend TypeScript checking and the Vite production build. `npm.cmd run lint` passed for 46 files. Vitest passed 13 tests across five files. The updated Compose stack applied migrations and initially reached healthy status; PostgreSQL then performed crash recovery, and scenario requests timed out. Thus prior 18-scenario/invariant results remain useful baseline evidence, but they are not a fresh pass for this image. The latest-image check is documented in [FINAL_REPORT.md](FINAL_REPORT.md).

No remote push, public deployment, assessment-form submission, or external video upload was performed. Before submission, rerun the suite on a stable Docker Engine, capture and host the walkthrough, authorize a repository URL, push, and submit the form personally.
