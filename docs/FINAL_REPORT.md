# Final assessment report

**Evaluation: Strong.** The stable build passed all 18 official scenarios, including the four named Outstanding scenarios. All ten live invariants passed and the stable run recorded end-to-end correlation. The employer's own scenarios and the final submission video remain outstanding.

## Runtime and verification

| Check | Status | Observed result |
| --- | --- | --- |
| Docker and portal | PASS | Docker Desktop 4.102.0, Engine 29.10.1. Restored the existing project at [localhost:8113](http://localhost:8113). Both the frontend and gateway `/readyz` returned HTTP 200. |
| Final container health labels | PARTIAL | All 15 containers were running after the browser checks. Thirteen had healthy Docker checks. MinIO passed its direct HTTP readiness probe. RabbitMQ accepted AMQP connections but the saved container's old diagnostic check still reported unhealthy. The future Compose probe passed on the saved broker. |
| Official scenarios | PASS | S1 through S18 each passed on the preserved stable deployment. [Per-scenario matrix](TRACEABILITY.md). |
| Live invariant audit | PASS | I1 through I10 each passed in the stable checkpoint and the post-restore checker again passed all ten. The checkpoint checked real synthetic applications, photos and scans. The post-restore standard audit checked privacy route guards. |
| Regular Vitest | PASS | 13 tests in five files. I2/I3 used 300 allocations with seed 20261219 and 65 action sequences with seed 20261220. |
| Playwright | PASS | All four workflows passed across focused runs. Candidate registration and board inspection passed first. The candidate/department result and live Scenario 4 workflows passed after broker recovery. [Closeout evidence](../reports/assessment/final-verified-2026-12-20/closeout.md). |
| Live I4 fast-check | PASS | One live test passed, including eight randomized sequences with seed 20261220. The canonical fixture sheet persisted, and totals remained 15 sheets and 72 score rows after repeated actions. An earlier attempt reached the property and hit HTTP 500 during PostgreSQL recovery. The same seed passed on retry. [Evidence](../reports/assessment/final-verified-2026-12-20/i4-property.json). |
| Scanner CLI and end-to-end trace | PASS | Preserved standalone interruption and fault-injection runs and the stable cross-service trace. [Evidence directory](../reports/assessment/final-verified-2026-12-20/). |
| Lint and type checking | PASS | Both commands passed after the harness change. |
| Production build | PASS | Stable checkpoint production build passed. The fixes are in the test harness and documentation. The deployed runtime image was reused. |

The I4 command uses `PARIKSHA_API_URL` to keep the HTTP endpoint separate from the Vite asset base. The assertions still validate canonical IDs, invariant totals and reuse of the same scoring run.

## Performance evidence

| Workload | Measured result |
| --- | --- |
| Authenticated result baseline | 2,000/2,000 HTTP 200 at 47.64 requests/s, p95 1,437.51 ms. |
| Isolated repeat | 2,000/2,000 HTTP 200 at 54.05 requests/s, p50 669.30 ms, p95 1,377.09 ms, p99 1,785.24 ms. |
| Examination and scoring stopped | 500/500 HTTP 200 at 28.12 requests/s, p95 1,226.87 ms. |
| Worker recovery | Earlier persisted-checkpoint measurements were 29.530 s for admit cards and 16.761 s for scoring. The stable S4 recorded 3.748 s recovery for eight cards. |
| Concurrent downloads | Earlier run finished 24 downloads in 4.774 s and drained an eight-card queue in 7.744 s. |

These are local samples. The 556 average result lookups/s and 500 notifications/s derived from the brief are planning targets. See [load evidence](../reports/load-tests/README.md) and [operations](operations.md).

## Limitations and submission

- The earlier clean-clone test ran all 18 scenarios and scaled two worker types. This session reused the existing deployment and preserved runtime volumes. A previous Docker VM OOM and a transient PostgreSQL recovery explain the environment interruptions. [Recovery diagnosis](../reports/assessment/recovery-diagnosis.md).
- Late in this closeout Docker reported that the RabbitMQ container was OOM-killed. The existing broker was restarted, and orphaned processes from timed-out checks were cleared inside the broker container. The Compose source now uses a lighter AMQP listener probe for future containers. Candidate sign-in can return HTTP 503 during dependency recovery even when gateway readiness responds. [Closeout evidence](../reports/assessment/final-verified-2026-12-20/closeout.md).
- The repository pattern scan covered the tracked files and nine reachable checkpoint commits. No common real credential signatures were identified. Existing Git author metadata includes a personal email, so review whether that metadata may be published before pushing. [Compliance audit](COMPLIANCE_AUDIT.md).
- The live recovery rehearsal and recording instructions are in the [demo script](DEMO_SCRIPT.md). The 40.92-second preview does not satisfy the narrated video requirement.
- The updated hiring manager email permits a local demonstration and no cloud link. Use a blank live URL field, or enter `Not deployed` if required. Verify the public repository and Drive or Loom link in a private window, prepare the résumé PDF and design answers, and submit the form personally. The invitation subject and message body list different deadlines. The earlier time in the message body is December 20 at 5:00 PM IST.

## GitHub publication

The assessment is published on public branch `main`. Publication retained the commit sequence and reviewed files with no-reply author metadata and redacted workstation paths. The original local history is preserved. [GitHub repository](https://github.com/swaroopnaidu143/ParikshaHub)

Use a clone of the public branch to add the walkthrough link to the README:

```powershell
git clone --branch main https://github.com/swaroopnaidu143/ParikshaHub.git ParikshaHub-public
Set-Location ParikshaHub-public
# Add the verified video link to README.md before staging.
git add README.md
git -c user.name=swaroopnaidu143 -c user.email=144467655+swaroopnaidu143@users.noreply.github.com commit -m "Add assessment walkthrough link"
git push origin main
```

Open the repository and walkthrough in a private window before submitting.
