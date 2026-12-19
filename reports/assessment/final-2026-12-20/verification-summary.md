# Final verification attempt — 2026-12-19

This report records the latest-source verification attempt. It distinguishes command outcomes from historical evidence.

## Completed checks

| Command/action | Outcome |
| --- | --- |
| `docker compose -p parikshahub-final ... up -d --build --wait` with port 8113 | Image built. Backend Prisma generation and TypeScript compilation passed. Frontend TypeScript check and Vite production build passed. Compose applied migrations `202612190001_initial`, `202612190002_exam_generation`, and `202612190002_inbox_trace`; services initially reached healthy status. |
| `npm.cmd run lint` | PASS, 46 source files. |
| `npm.cmd test` (outside workspace sandbox after sandbox parent-directory denial) | PASS, 5 files and 13 tests, 0 failures, 16.68 seconds. |
| `node simulators/scanning-hub.mjs --help` | PASS, printed CLI syntax. This does not verify an upload against the live API. |
| `node scripts/openapi.mjs` | PASS, regenerated OpenAPI after adding inbox inspection routes. |
| `docker compose ... config --quiet` after resource-limit changes | PASS, Compose configuration parses with the new service memory ceilings and six-database PostgreSQL readiness query. |
| Video metadata and sampled frames | PASS: 40.92 sec, 800×450, 25 fps, no audio. Shows architecture, application/admit card, live card worker instance replacement, and invariant list. No published result or event trace is visible. |

## Failed or incomplete checks

| Check | Observed result |
| --- | --- |
| First `npm.cmd run scenario:all` against rebuilt stack | Scenario logins returned HTTP 500. Application logs contained Prisma error `57P03` (database in recovery mode); PostgreSQL log recorded unclean shutdown, automatic recovery, then ready state. |
| Retried `npm.cmd run scenario:all` | Scenario HTTP operations timed out. The run was interrupted after repeated timeouts. Latest attempt outputs are in the scenario JSON files in this directory. |
| Live endpoint availability | Requests to `localhost:8097`, `8108`, `8112`, and `8113` timed out at end of verification. No URL is certified as currently responding. |
| `npm.cmd run test:live:i4` | Not run: requires a stable live assessment API/database. |
| Latest-image full invariant audit | Not run to completion after the database became unavailable. |
| Latest-image Playwright workflows | Not run. Earlier three Playwright flows remain historical. |
| Latest-image end-to-end correlation check | Not completed; latest built image includes inbox metadata, but runner did not reach its trace-verification stage. |
| Fresh load test | Not run; prior load measurements retained because lookup/scoring logic was not changed. |

## Runtime root cause established

Docker Desktop WSL VM logs identify the root cause of the runtime outage. At 18:37:41Z, `wsl-bootstrap` invoked the OOM killer; at 18:37:49Z the kernel logged `global_oom` and killed PID 30938 (`MainThread`) in container cgroup `aacd52d99eff...`. Docker containerd then logged event `context deadline exceeded` and inactive streams. Docker Desktop's API proxy timed out on `/containers/json` and `/images/json`. Windows host CPU measured 98–100%, available physical memory ranged from 718 MiB to 2.1 GiB, and C: had 251.8 GiB free. PostgreSQL logs show an unclean shutdown, automatic recovery, successful checkpoint and `ready to accept connections`; error 57P03 explains the concurrent application login failures. The OOM victim is not conclusively mapped to PostgreSQL, so we do not claim Postgres was directly killed by the kernel. Full details: `reports/assessment/recovery-diagnosis.md`.

Docker `info` remained responsive, but `ps`, inspect, Compose stop and direct stop/kill calls for the failed test stack hung. Thus redundant test containers could not be confirmed stopped. No WSL/Docker Desktop restart was initiated because that could interrupt unrelated projects. Host disk capacity was checked; Docker's internal filesystem space remains unverified.

## Historical evidence retained

The earlier isolated build recorded 18/18 scenario passes and 10/10 invariant passes; earlier local load runs recorded 2,000/2,000 lookups at 47.64 requests/s (p95 1,437.51 ms), 2,000/2,000 at 54.05 requests/s (p95 1,377.09 ms), and 500/500 at 28.12 requests/s with examination/scoring stopped. These results predate the latest inbox-trace migration and are not claimed as fresh verification.

The errors above indicate a local runtime/database recovery failure during the final verification window. They are not evidence that the scenario business rules failed, and they do prevent claiming current-image end-to-end success.
