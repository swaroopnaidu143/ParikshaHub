# Final assessment report

**PASS** 18 · **PARTIAL** 0 · **FAIL** 0 · **NOT IMPLEMENTED** 0

[Official scenario and invariant matrix](TRACEABILITY.md) · [Operations](operations.md) · [Solution](solution.md)

## Measured result lookups

| Run | Requests | HTTP 200 | Requests/s | p95 |
| --- | ---: | ---: | ---: | ---: |
| Original local baseline | 2,000 | 2,000 | 47.64 | 1,437.51 ms |
| Isolated assessment | 2000 | 2000 | 54.05 | 1377.09 ms |
| Examination and Scoring stopped | 500 | 500 | 28.12 | 1226.87 ms |

Both primary measurements used 40 concurrent requests. The outage sample used 20. The result records and competing host workloads can differ between runs. [Baseline JSON](../reports/load-tests/result-lookup.json) · [Repeat JSON](../reports/load-tests/assessment-result-lookup.json) · [Outage JSON](../reports/load-tests/assessment-scoring-outage.json)

The new result read path joins the committed publication pointer, release and candidate entry in one indexed PostgreSQL statement. The gateway still checks current sessions through the Application service. The scale plan targets roughly 556 average lookups per second. Notification throughput of 500 successful deliveries per second requires additional channel capacity because the SMS contract allows 100 attempts per second. The local test does not establish either production capacity target.

## Evidence scope

The assessment uses synthetic data, a single host, PostgreSQL namespaces, bounded uploads and local provider simulations. A delayed callback uses a one-hour virtual advance. Worker crash tests use SIGKILL after persisted checkpoints, with the Compose restart policy providing the replacement process. A provider receipt and stable operation key bound the logical delivery claim. A successful help-desk or handset receipt is outside the simulated contract.

JPEG inspection checks framing and PNG inspection decodes and validates the image data. The corrupt-image scenario exercises PNG. Production high-volume scanning would benefit from a sandboxed decoder for all supported formats. The merit drill deletes only the derived projection. Authoritative release rows and source history stay immutable.

Use the matrix for any failed or partially exercised criteria. Production workloads require sharded cohorts, object-store lifecycle controls, authenticated replica reads with a consistent publication pointer, quota coordination and an external provider capacity test.

## Official assessment completion

- **Verified level:** Strong scenario coverage in a synthetic, scaled-down local environment. The final compliance audit records remaining Outstanding evidence gaps (I4 fast-check property coverage, standalone scanning simulator, live verification of final correlation propagation, and hosted walkthrough link). This is not a production-capacity certification.
- **Official scenarios:** 18 PASS, 0 PARTIAL, 0 FAIL, 0 NOT IMPLEMENTED. Each scenario also ran once from a fresh local clone using the Docker-only runner. [Fresh-clone evidence](../reports/assessment/clean-clone/acceptance.md); each JSON is under [clean-clone scenario evidence](../reports/assessment/clean-clone/).
- **Invariants:** 10 PASS in the live service audit. Randomized allocation properties cover I2/I3; I4 uses deterministic seeded upload retry actions and live duplicate/recovery evidence, not a fast-check property. [Audit output](../reports/assessment/invariants.json), [database constraints](../reports/assessment/constraints.txt).
- **Automated tests:** 13 Vitest checks across unit, integration and property suites; 3 Playwright workflows passed. Scenario-runner checks are reported separately from framework test totals.
- **Fresh-clone build checks:** production build, lint and TypeScript checks passed. The all-scenario Docker run completed against the clone at commit `3492e313343d2d6a4870254c7b590061e5ecdea7`. Later runner-only timing instrumentation passed Scenarios 4 and 11 against live isolated Compose services.
- **Current local service:** isolated verification project at `http://localhost:8108`; the original demo gateway remains healthy at `http://localhost:8097`. [Final Docker snapshot](../reports/assessment/clean-clone/containers.txt).

## Additional measured performance

| Workload | Result |
| --- | --- |
| Authenticated result baseline | 2,000/2,000 HTTP 200; 47.64 requests/s; p50 728.28 ms, p95 1,437.51 ms, p99 2,947.96 ms; no non-2xx or network errors. |
| Isolated repeat, same 2,000 requests and concurrency 40 | 2,000/2,000 HTTP 200; 54.05 requests/s; p50 669.30 ms, p95 1,377.09 ms, p99 1,785.24 ms; no non-2xx or network errors. |
| Result lookup with Examination and Scoring stopped | 500/500 HTTP 200; 28.12 requests/s; p50 600.79 ms, p95 1,226.87 ms, p99 1,678.40 ms; 20 concurrent requests. |
| Admit-card batch with actual worker restart | 8 cards generated in 36.624 s in the timed run; 29.530 s from observed persisted crash checkpoint to completed job. |
| Scoring batch with actual worker restart | 8 marks recovered in 16.761 s from observed persisted crash checkpoint to completed run. |
| Concurrent card access during generation | 24 PDF downloads in 4.774 s; the eight-card generation queue drained in 7.744 s. |

Recovery measurements include local scheduler and host contention and are not capacity promises. Result lookup runs use synthetic data on a single local host; 556 average lookups/s and 500 successful notifications/s remain scaling targets, not measured results. The simulator validates SMS quota, drops and fallback logic but does not prove a real provider's handset delivery.

## Known limits

Image validation fully decodes PNG; JPEG validation checks framing. Production scanning should use a sandboxed decoder for every accepted format. Scenario reruns that mutate the global exam roster require a fresh project/database, because older unresolved synthetic candidates are legitimate publication blockers. One timing attempt against a previously used volume demonstrated that barrier; the fresh-volume retest passed. See [timing-run context](../reports/assessment/recovery-duration/measurement-context.txt).

The primary demo credentials are synthetic, documented in README, and intended only for local review. No public deployment, remote push or assessment-form submission was performed.

## Repository and test checks

The final source passed `node --check scenarios/assessment.mjs`, `npm.cmd run lint`, and `npm.cmd run typecheck`. Vitest passed all 13 checks in Docker; the 3 Playwright workflows passed on the running assessment stack. The host Vitest launch was blocked by the workspace sandbox denying parent-directory access, so the same test suite was run inside the fresh Docker image as root, without modifying the production container user or global PowerShell policy. A targeted scan found no private-key, AWS-key, GitHub-token or common API-key patterns. The dependency lockfile, Prisma schema and migration are present. See [security and repository scan](../reports/assessment/security-scan.txt) and [test evidence](../reports/assessment/unit-run.txt).

The December 19 source/documentation review is recorded in [COMPLIANCE_AUDIT.md](COMPLIANCE_AUDIT.md). Its source-level correlation additions passed TypeScript and lint checks but were not rebuilt into a running Docker image during that review.
