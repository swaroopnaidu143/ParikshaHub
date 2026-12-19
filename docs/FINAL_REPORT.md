# Final assessment report — verification status

Updated: 2026-12-19. This report distinguishes historical passing evidence from the latest build. No test result is inferred from source code alone.

## Latest verification summary

| Check | Result | Evidence |
| --- | --- | --- |
| Backend and frontend production build | PASS | Isolated Docker build `parikshahub-final:local`; backend TypeScript compilation and Vite production bundle completed. |
| Type checking | PASS | The Docker build ran backend `tsc -p tsconfig.json` and web build ran `tsc --noEmit -p apps/web/tsconfig.json`. |
| Lint | PASS | `npm.cmd run lint`: 46 source files checked. |
| Vitest | PASS | Latest host run outside the workspace sandbox: 5 files, 13 passed, 0 failed, 16.68s. |
| Playwright | PARTIAL | Three workflows passed on the earlier verified stack; the modified tests were not rerun against this image. |
| Fresh Compose startup | PARTIAL | Updated image built, all service databases migrated and containers reached healthy state. PostgreSQL then entered automatic crash recovery during scenario setup; scenario requests timed out and the local endpoints stopped responding. |
| Official scenarios on previous image | PASS | Previous isolated report recorded 18/18. See `reports/assessment/clean-clone/` and prior per-scenario evidence. That build predates the latest inbox trace migration. |
| Official scenarios on latest image | PARTIAL | The attempted run did not complete because of PostgreSQL restart/recovery and API timeouts. Latest-attempt files are in `reports/assessment/final-2026-12-20/`; these are failure evidence, not passes. |
| Invariants on latest image | NOT VERIFIED | No current live audit completed after the PostgreSQL recovery event. Earlier audit reported I1–I10 passing. |
| I4 fast-check live property | NOT VERIFIED | `tests/live/i4-ingestion.test.ts` exercises the live DB-backed API, but the required stable running API was unavailable. |
| Correlation trace through inboxes | NOT VERIFIED | Migration, API and runner are implemented and included in the built image; the all-scenario trace postscript did not complete. |
| Load tests | PASS (prior measurements) | Prior measured local evidence is retained below; no new performance claim is made for the latest image. |

## Official scenario matrix

Prior clean-clone evidence reported all 18 scenarios passing. The latest image did not complete an end-to-end scenario run. Status below is for latest-image verification, so it remains PARTIAL pending a stable rerun.

| # | Scenario | Latest status | Primary evidence |
| ---: | --- | --- | --- |
| 1 | Payment timeout and duplicate callbacks | PARTIAL | Prior S1 pass; latest runner startup encountered database/API failure. |
| 2 | Deterministic centre allocation | PARTIAL | Prior S2 pass; latest runner startup encountered database/API failure. |
| 3 | Centre cancellation and reallocation | PARTIAL | Prior S3 pass; latest retry timed out. |
| 4 | Admit-card worker crash recovery | PARTIAL | Prior real kill/restart pass; latest attempt timed out. |
| 5 | Priority photo regeneration | PARTIAL | Prior S5 pass; latest runner startup encountered database/API failure. |
| 6 | Concurrent card downloads | PARTIAL | Prior S6 pass; latest run did not reach this verification. |
| 7 | Interrupted and duplicate sheet uploads | PARTIAL | Prior S7 pass; latest run did not complete. |
| 8 | Unreadable sheets and manual review | PARTIAL | Prior S8 pass; latest run did not reach this verification. |
| 9 | Exactly-once objection refunds | PARTIAL | Prior S9 pass; latest run did not reach this verification. |
| 10 | Answer-key revision and rescoring | PARTIAL | Prior S10 pass; latest runner startup encountered database/API failure. |
| 11 | Scoring worker crash recovery | PARTIAL | Prior real kill/restart pass; latest run did not reach this verification. |
| 12 | Scheduled publication and independent results | PARTIAL | Prior S12 outage pass; latest run did not reach this verification. |
| 13 | SMS reconciliation and WhatsApp fallback | PARTIAL | Prior S13 pass; latest run did not reach this verification. |
| 14 | Corrected published revision | PARTIAL | Prior S14 pass; latest run did not reach this verification. |
| 15 | Late and out-of-order attendance | PARTIAL | Prior S15 pass; latest run did not reach this verification. |
| 16 | Corrupt-image quarantine | PARTIAL | Prior S16 pass; latest run did not reach this verification. |
| 17 | Event schema compatibility | PARTIAL | Prior S17 pass; latest run did not reach this verification. |
| 18 | Merit projection reconstruction | PARTIAL | Prior S18 pass; latest run did not reach this verification. |

## Invariant matrix

| Invariant | Latest status | Evidence boundary |
| --- | --- | --- |
| I1 Payments and refunds | PARTIAL | Earlier live audit and S1/S9 passed; latest live audit unavailable. |
| I2 Capacity | PARTIAL | Earlier deterministic and randomized allocation checks passed; latest live audit unavailable. |
| I3 One active seat and repeatability | PARTIAL | Earlier deterministic and randomized allocation checks passed; latest live audit unavailable. |
| I4 Sheet durability and single scoring | PARTIAL | Earlier S7/S11 and audit passed; new randomized live property was not run. |
| I5 Mark provenance | PARTIAL | Earlier S10/S11 and audit passed; latest live audit unavailable. |
| I6 Publication barrier | PARTIAL | Earlier S8/S12 and audit passed; latest live audit unavailable. |
| I7 Immutable revisions | PARTIAL | Earlier S10/S14/S18 and audit passed; latest live audit unavailable. |
| I8 Credential revocation | PARTIAL | Earlier S3/S5/S14 and audit passed; latest live audit unavailable. |
| I9 Notification delivery and deduplication | PARTIAL | Earlier S3/S13/S14 and audit passed; latest live audit unavailable. |
| I10 Candidate resource authorization | PARTIAL | Earlier authorization checks and audit passed; latest live audit unavailable. |

## Performance evidence retained

These are previous local measurements and not production capacity guarantees. The source changes since these measurements do not alter result lookup/scoring logic, but the latest image has not had a repeat load test.

| Workload | Measured result |
| --- | --- |
| Authenticated result baseline | 2,000/2,000 HTTP 200; 47.64 requests/s; p50 728.28 ms, p95 1,437.51 ms, p99 2,947.96 ms. |
| Isolated repeat | 2,000/2,000 HTTP 200; 54.05 requests/s; p50 669.30 ms, p95 1,377.09 ms, p99 1,785.24 ms. |
| Examination and scoring stopped | 500/500 HTTP 200; 28.12 requests/s; p50 600.79 ms, p95 1,226.87 ms, p99 1,678.40 ms. |
| Admit-card worker recovery | Earlier run generated 8 cards; measured persisted-checkpoint recovery 29.530 s. |
| Scoring worker recovery | Earlier run recovered 8 marks in 16.761 s. |
| Concurrent downloads | Earlier run completed 24 downloads in 4.774 s; eight-card queue drained in 7.744 s. |

The platform targets approximately 556 average result requests/s and 500 successful notifications/s. Neither target was measured locally. The SMS simulator is limited to 100 attempts/s; real channel capacity, carrier delivery and infrastructure estimates are documented in `operations.md` and remain planning assumptions.

## Walkthrough video

The existing `reports/assessment/walkthrough.webm` is a genuine 40.92-second, 800×450, 25 fps recording with no audio. Frame review confirms an architecture slide, a candidate portal with application and admit card, a Scenario 4 card worker progressing from 2/8 to 8/8 with a changed container instance, and an invariant list. It does **not** visibly demonstrate a published result, event/queue trace, or narration. It therefore does not meet the requested 2:30–3:00 walkthrough on its own. See `DEMO_SCRIPT.md` for the recording sequence. Candidate must record and host it on Drive or Loom; no upload was performed.

## Submission state and limitations

- **Assessment level supported by prior evidence:** Strong. The latest image is not fully recertified, so Outstanding is not claimed.
- **Latest Docker health:** the stack initially reached healthy state, then PostgreSQL automatic recovery coincided with login failures and API timeouts. Current endpoint availability was not verified. Earlier 8097, 8108, 8112 and fresh 8113 endpoints timed out in the final check.
- **Secrets/personal data:** earlier tracked-file pattern scan passed; all demo identities are synthetic. No newly introduced real personal data or credentials were added.
- **AI disclosure and verification methodology:** see `solution.md`, `INTERVIEW_GUIDE.md`, and `operations.md`.
- **Manual steps:** rerun full verification on a stable Docker engine, record the scripted 2:30–3:00 walkthrough, upload it and add its share link, authorize a repository URL, then push and submit the form personally before the deadline.
- No remote push, external upload, deployment, or assessment-form submission was performed.
