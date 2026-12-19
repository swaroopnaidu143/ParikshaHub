# Final assessment report

**PASS** 0 · **PARTIAL** 18 · **FAIL** 0 · **NOT IMPLEMENTED** 0

[Official scenario and invariant matrix](TRACEABILITY.md) · [Operations](operations.md) · [Solution](solution.md)

## Measured result lookups

| Run | Requests | HTTP 200 | Requests/s | p95 |
| --- | ---: | ---: | ---: | ---: |
| Original local baseline | 2,000 | 2,000 | 47.64 | 1,437.51 ms |
| Isolated assessment | Pending repeat measurement | | | |

The new result read path joins the committed publication pointer, release and candidate entry in one indexed PostgreSQL statement. The gateway still checks current sessions through the Application service. The scale plan targets roughly 556 average lookups per second. Notification throughput of 500 successful deliveries per second requires additional channel capacity because the SMS contract allows 100 attempts per second. The local test does not establish either production capacity target.

## Evidence scope

The assessment uses synthetic data, a single host, PostgreSQL namespaces, bounded uploads and local provider simulations. A delayed callback uses a one-hour virtual advance. Worker crash tests use SIGKILL after persisted checkpoints, with the Compose restart policy providing the replacement process. A provider receipt and stable operation key bound the logical delivery claim. A successful help-desk or handset receipt is outside the simulated contract.

Use the matrix for any failed or partially exercised criteria. Production workloads require sharded cohorts, object-store lifecycle controls, authenticated replica reads with a consistent publication pointer, quota coordination and an external provider capacity test.
