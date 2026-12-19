# Event catalogue

The schema-version-1 envelope contains an event UUID, event type, producer, occurrence time, aggregate ID and version, correlation ID, optional causation ID and validated payload. Runtime definitions live in [the event contract](../packages/contracts/events.ts).

| Producer | Event types | Consumer queue |
| --- | --- | --- |
| Application | ApplicationSubmitted, CandidatePhotoUpdated, PaymentInitiated | Retained history |
| Application | PaymentConfirmed, FeeWaiverApproved | allocation |
| Allocation | AllocationRequested | allocation |
| Allocation and its worker | SeatAllocated, AdmitCardRevoked | examination |
| Allocation | CentreCancelled | Retained history |
| Examination | AttendanceRecorded, SheetUploaded, AnswerKeyPublished, ObjectionSubmitted, RefundCompleted | Retained history |
| Examination | ResultSnapshotPrepared | results |
| Results | ResultPublished, ResultRevisionPublished | notifications |
| Notification worker | NotificationDelivered, DepartmentNotificationAcknowledged | Retained history |

The runtime contract currently implements this complete payload catalogue. Events described as retained-history-only are persisted and replayable but intentionally have no active consumer in this assessment topology.

| Producer | Event (schema version) | Active consumer/effect |
| --- | --- | --- |
| Application | ApplicationSubmitted (1) | Retained history |
| Application | CandidatePhotoUpdated (1, 2) | Allocation; V1 also legacy-photo |
| Application | PaymentInitiated (1) | Retained history |
| Application / reconciliation | PaymentConfirmed (1) | Allocation |
| Application | FeeWaiverApproved (1) | Allocation |
| Allocation worker/API | AllocationRequested (1) | Allocation |
| Allocation | SeatAllocated (1) | Examination |
| Allocation | AdmitCardRevoked (1) | Examination |
| Allocation | CandidateRelocated (1) | Notifications |
| Examination | SheetQuarantined (1) | Notifications |
| Allocation | CentreCancelled (1) | Retained history |
| Examination | AttendanceRecorded (1) | Retained history; scoring reads revisioned attendance state |
| Examination | SheetUploaded (1) | Retained history; scoring reads accepted sheet state |
| Examination | AnswerKeyPublished (1) | Retained history; scoring reads versioned key state |
| Examination | ObjectionSubmitted (1) | Retained history |
| Examination | RefundCompleted (1) | Retained history |
| Scoring worker | ResultSnapshotPrepared (1) | Results |
| Results | ResultPublished (1) | Notifications |
| Results | ResultRevisionPublished (1) | Notifications |
| Notification worker | NotificationDelivered (1) | Retained history |
| Notification worker | DepartmentNotificationAcknowledged (1) | Retained history |

Persistent messages require publisher confirms. A producer retains confirmed events in its outbox. Consumers use quorum queues, prefetch 1 and manual acknowledgement after their inbox and business effects commit. Retries use durable queues at 1, 4, 16, 64 and 256 seconds, then a dead-letter queue. Allocation requests, card revocations and result corrections use urgent quorum priority.

Inbox rows retain event type, producer, aggregate and correlation ID in the same transaction as consumer effects. Board operators can inspect producer history with `GET /api/{service}/events` and correlated consumer receipts with `GET /api/{service}/events/inbox?correlationId=...`. These endpoints are authenticated. AMQP `correlationId` and `messageId` match the persisted envelope, and durable allocation/card/scan/scoring jobs expose their originating correlation ID in job progress.

Board users can inspect event metadata at `GET /api/{service}/events` and replay a retained event with `POST /api/{service}/events/replay/{id}`. Replay preserves the original envelope and event identity. Already committed inbox entries skip duplicate business effects. A failed producer progress update can republish a confirmed event after restart.

The notification worker uses stable channel identities and receipt reconciliation. A confirmed SMS failure triggers immediate fallback. A silent drop triggers fallback after three pending outcomes. WhatsApp and department delivery retry with backoff. Exhausted deliveries remain visible for a board operator to requeue without changing provider identity. The local provider simulates terminal delivery receipts. Its department endpoint verifies an HMAC over the stable operation key, revision and reason. It persists and returns the same acknowledgement UUID after a successful dispatch.

## Assessment event evolution

| Event | Routing | Effects |
| --- | --- | --- |
| CandidatePhotoUpdated V1 | CandidatePhotoUpdated | Legacy photo consumer records the V1 receipt. Allocation updates the photo version and queues urgent regeneration where an active seat exists. |
| CandidatePhotoUpdated V2 | CandidatePhotoUpdated.v2 | Allocation validates the additive content revision and normalises it into the same guarded projection. The legacy queue receives V1 only. |
| CandidateRelocated V1 | CandidateRelocated | Notifications creates one candidate delivery keyed by relocation version and applicant. |
| SheetQuarantined V1 | SheetQuarantined | Notifications records a reviewer alert keyed by the quarantined sheet identity. |

The assessment uses separate distinct event envelopes to exercise both schemas. A consumer inbox prevents repeat application of the same envelope. The allocation consumer also checks the candidate's aggregate version so older photo events cannot replace a newer image. Card and scoring jobs use durable SQL records rather than a second broker delivery protocol. The result merit view is derived from persisted immutable result snapshots and can be deleted in the isolated assessment and rebuilt without altering historical selection identifiers.
