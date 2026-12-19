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

## Official scenario verification and closeout

The final prompt supplied the authoritative scenario definitions. The isolated full run recorded **18/18 PASS**. A separate clone at commit `3492e313343d2d6a4870254c7b590061e5ecdea7` completed the Docker-only runner for all 18 scenarios. The clean-clone proof, per-scenario JSON, final container snapshot and command are in [assessment/clean-clone](../reports/assessment/clean-clone/acceptance.md). Scenarios 4 and 11 were rerun after adding persisted-checkpoint recovery timing; both passed, with observed local recovery durations of 29.530 s and 16.761 s respectively.

The latest live audit reports **10/10 invariants PASS**. Framework verification comprises 13 Vitest checks and 3 Playwright workflows. The fresh clone also passed lint, both TypeScript projects, Vitest and production build. A container-only Vitest attempt initially failed because the production gateway is read-only and Vite writes a temporary config bundle; running that verification process as container root passed without changing the runtime image or host project.

A one-time timing rerun against an already-mutated database correctly hit the publication barrier for an older synthetic candidate with incomplete attendance. The scoring recovery metric was then measured on a freshly migrated isolated database. Fresh named volumes are required for independent reruns. The original demo at port 8097 was not stopped or modified; the isolated final verification site is at port 8108.

Measured result reads: 2,000/2,000 HTTP 200 at 54.05 requests/s (p95 1,377.09 ms) on the repeat run; 500/500 HTTP 200 at 28.12 requests/s while Examination and Scoring were stopped. See [the final report](FINAL_REPORT.md) and [traceability](TRACEABILITY.md).

The final security-pattern scan found no likely key/token formats. package-lock.json, the Prisma schema and migration are present. Source history is preserved; all changes are local and have not been pushed.

## Final compliance audit — December 19, 2026

Added [the final compliance matrix](COMPLIANCE_AUDIT.md), expanded solution verification/limitations, completed the implemented event catalogue, and added the missing application session inspection route to OpenAPI. Persisted allocation, card and scan batch jobs now carry the originating correlation ID. `npm.cmd run lint`, `npm.cmd run typecheck`, `node scripts/openapi.mjs`, OpenAPI parse/path check and `git diff --check` passed. The host Vitest retry outside the sandbox reported 8 passed, 2 timed out and 3 skipped: the 5-second fast-check budgets expired under this host run, and HTTP setup exceeded its 10-second hook budget. Historical clean-clone Docker evidence remains 13/13 passed; no Docker-backed rerun was possible in this review because access to the Docker engine pipe was denied. The compliance matrix records remaining PARTIAL items; no push or external upload occurred.
