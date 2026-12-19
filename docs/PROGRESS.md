# Progress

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
