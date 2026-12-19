# ParikshaHub solution

The application uses a React portal, an Express gateway and six privately networked service databases. [Architecture and scale](ARCHITECTURE.md) describes the deployed boundaries.

```mermaid
flowchart LR
  Portal --> Gateway
  Gateway --> Application
  Gateway --> Allocation
  Gateway --> Examination
  Gateway --> Results
  Application --> RabbitMQ
  Allocation --> RabbitMQ
  Examination --> RabbitMQ
  RabbitMQ --> Results
  RabbitMQ --> Notifications
  AllocationWorker --> AllocationDB[(Allocation DB)]
  AdmitCardWorker --> AllocationDB
  AdmitCardWorker --> ObjectStore[(Private S3)]
  ScoringWorker --> ExaminationDB[(Examination DB)]
  Examination --> ObjectStore
  Results --> ResultsDB[(Results DB)]
  NotificationWorker --> Simulator
```

Application owns credentials, photos, fees and reconciliation. Allocation owns eligibility, constraints, assignments and card artefacts. Examination owns attendance, scan batches, validation, marking, keys and refunds. Results owns the publication barrier, immutable result snapshots, ranking, selection verification and the rebuildable merit projection. Notifications owns logical deliveries and receipt reconciliation. The simulator owns its independent provider operation ledger.

A receipt is an idempotent external provider effect identified by a durable key. A lost provider response does not imply that the charge, refund or delivery failed. RabbitMQ uses a transactional outbox and an inbox constrained by event identity. Card and scoring workers take PostgreSQL row locks with SKIP LOCKED and advance durable checkpoints in the same transaction as their database effects. Objects use stable private keys. Scoring rejects stale inputs before the run becomes publishable. Result reads use the committed snapshot and do not call scoring services.

Browser bearer secrets are opaque and stored as hashes by the authentication service. The gateway replaces user-supplied identity fields before forwarding and queries current session state. Services limit role and object ownership. Callback and department simulation requests are signed. Assessment-only failure controls require both a board or finance session and the assessment override where noted. Use synthetic data for the assessment stack. Demo identities and configuration are development fixtures.

Measured capacity and limitations are recorded in the [final report](FINAL_REPORT.md). The project was implemented with AI coding assistance for source changes, test orchestration and documentation. The evidence consists of actual runs in the local Docker environment.

## Assessment verification

The authoritative requirements and conflict decisions are in [REQUIREMENTS.md](REQUIREMENTS.md); the local-topology decision is recorded in [ADR 0001](adr/0001-local-topology.md). The [traceability matrix](TRACEABILITY.md) maps every official scenario and invariant to implementation, tests, runner and evidence. Actual clean-clone commands and results are recorded in [acceptance evidence](../reports/assessment/clean-clone/acceptance.md) and the [final report](FINAL_REPORT.md). The runner uses synthetic candidates against live Compose services, injects worker termination and provider/network faults, verifies persisted outcomes and writes JSON evidence. Vitest and Playwright totals are reported separately from scenario counts.

## Known compliance limits

Scanner upload fault injection currently lives in the assessment scenario runner rather than a separately packaged scanning-hub simulator. I4 has repeat-upload and deterministic seeded action-sequence coverage, but no dedicated `fast-check` property suite. The correlation-ID additions to persisted allocation, card and scan jobs are source-verified; prior full scenario evidence predates these additions and has not been rerun against a rebuilt image. The walkthrough is a real 40.92-second local recording, but it has not been uploaded to Drive or Loom. See [the final compliance audit](COMPLIANCE_AUDIT.md) for status and evidence boundaries.

The candidate must share the walkthrough through Drive or Loom and add the link wherever the submission requests it. No external upload or GitHub push has been made.
