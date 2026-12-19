# Assessment traceability

The supplied brief defines I1–I10 and ends partway through Phase 2. It contains no official names or acceptance steps for the 18 scenarios. The live runner uses the workflow labels below. Official scenario-by-scenario sign-off remains open.

## Invariants

| ID | Business requirement | Owner and code | Automated verification | Evidence |
| --- | --- | --- | --- | --- |
| I1 | At most one exam charge and one refund per upheld objection | [Application](../services/application/routes.ts) and [Examination](../services/examination/routes.ts) | Lost provider replies, concurrency, duplicate callbacks, lost refund reply, live ledger audit | [Scenario](../reports/verification/scenario-run.txt), [audit](../reports/verification/invariant-audit.json) |
| I2 | Centre-shift capacity | [Allocation](../services/allocation/routes.ts) and [PostgreSQL constraints](../prisma/migrations/202612190001_initial/migration.sql) | Generated capacities and occupied seats, live capacity waitlist, audit | [Property test](../tests/property/allocation.test.ts), [audit](../reports/verification/invariant-audit.json) |
| I3 | One active seat and deterministic reruns | [Allocator](../services/allocation/algorithm.ts) and [worker](../services/allocation/routes.ts) | Repeated allocation, shuffled inputs and replay after worker stop | [Property test](../tests/property/allocation.test.ts), [recovery](../reports/verification/recovery-run.txt) |
| I4 | Retain accepted sheets and score at most once per run | [Examination](../services/examination/routes.ts) and [score keys](../prisma/migrations/202612190001_initial/migration.sql) | Concurrent duplicate scans, review, repeated scoring identity and live uniqueness audit | [Scenario](../reports/verification/scenario-run.txt), [audit](../reports/verification/invariant-audit.json) |
| I5 | Preserve image, final key and normalisation lineage | [Examination](../services/examination/routes.ts) and [scoring](../services/examination/scoring.ts) | Original file read, lineage assertions, scoring rules and database counters | [Scoring tests](../tests/unit/scoring.test.ts), [audit](../reports/verification/invariant-audit.json) |
| I6 | Hold results until scoring completes and the announced time arrives | [Examination](../services/examination/routes.ts), [Results](../services/results/routes.ts) and [input seal](../prisma/migrations/202612190002_exam_generation/migration.sql) | Incomplete review blocks scoring, prepublication history remains absent, visible publication timestamp is due | [Scenario](../reports/verification/scenario-run.txt) |
| I7 | Publish numbered, immutable corrections with reasons | [Results](../services/results/routes.ts) and [mutation guard](../prisma/migrations/202612190002_exam_generation/migration.sql) | Correction appends next revision, original candidate detail remains identical, department sees reason | [Scenario](../reports/verification/scenario-run.txt), [browser](../reports/verification/browser-run.txt) |
| I8 | Reject revoked admit cards and withdrawn selections | [Allocation](../services/allocation/routes.ts) and [Results](../services/results/routes.ts) | Centre cancellation, replacement card, historical selection withdrawal and browser verification | [Scenario](../reports/verification/scenario-run.txt), [browser](../reports/verification/browser-run.txt) |
| I9 | Result receipt via a supported channel and no duplicate same-channel effects | [Notifications](../services/notifications/routes.ts) and [provider simulator](../services/simulator/routes.ts) | Silent SMS drop, WhatsApp success, signed department acknowledgement, live audit and stable provider keys | [Scenario](../reports/verification/scenario-run.txt), [audit](../reports/verification/invariant-audit.json) |
| I10 | Enforce candidate isolation for details, photos and sheets | [Gateway](../apps/api-gateway/gateway.ts), [Application](../services/application/routes.ts) and [Examination](../services/examination/routes.ts) | Other-candidate and unauthenticated access attempts against existing authorised resources | [Scenario](../reports/verification/scenario-run.txt), [audit](../reports/verification/invariant-audit.json) |

Run `npm test` for scoring, generated allocation and HTTP authorisation coverage. Run `npm run scenarios` for the business workflows and `node scenarios/recovery.mjs` for Docker worker downtime and duplicate replay. Run `npm run audit` against the live stack. Set `WALKTHROUGH_FIXTURE` to the same output path when running scenarios and audit to exercise three existing private resources.

## Live workflow groups

| Workflow | Services | Exercised behavior |
| --- | --- | --- |
| Application and photo | Application, gateway, object store | Candidate registration, ordered preferences, photo upload, ownership and access guards |
| Exam charge | Application, simulator | Committed charge with lost response, unsigned callback rejection, authoritative status disagreement, duplicate callback and concurrent requests |
| Waiver and missing callback | Application, simulator, allocation | Background status reconciliation, finance approval, charge prevented for waived applicant |
| Allocation and relocation | Allocation, RabbitMQ, allocation worker | Chronological processing, preference, capacity and accommodation waitlists, replay, centre cancellation and online credential rotation |
| Sheet, objection and scoring | Examination, simulator, object store | Out-of-order attendance, identical scans, manual review, paid objection, one refund after response loss, final-key gating and lineage |
| Scheduled publication and delivery | Results, examination, notification worker, simulator | Time gate, silent SMS fallback, signed webhook and reconciled department acknowledgement |
| Revision and selection | Results, examination, notification worker | Numbered immutable correction, visible reason, previous selection invalidation and revision delivery |

Per-row evidence concerns the scaled local environment described in the requirements and architecture documents.
