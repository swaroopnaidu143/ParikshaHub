# Scaled load test

On December 19, 2026, one Windows host ran the load generator and the Docker Desktop Linux VM. Docker reported 12 CPUs and 8,135,659,520 bytes of VM memory. The target was the authenticated candidate result endpoint through Express, backed by primary PostgreSQL. The fixture had a scored candidate and two immutable publications. Requests repeated that candidate's current result with the same session.

| Measurement | Observed |
| --- | ---: |
| Requests | 2,000 |
| Closed-loop concurrency | 40 |
| HTTP 200 | 2,000 |
| Failed requests | 0 |
| Elapsed | 41.98 s |
| Completion throughput | 47.64 requests/s |
| p50 latency | 728.28 ms |
| p95 latency | 1,437.51 ms |
| p99 latency | 2,947.96 ms |
| Max latency | 5,055.31 ms |

[Raw runner output](result-lookup.json)

To reproduce, run the live scenario with `WALKTHROUGH_FIXTURE` set. Use the fixture email as `LOAD_EMAIL`, set `LOAD_PATH=/api/results/me`, `REQUESTS=2000`, `CONCURRENCY=40` and run `npm run load`. Set `BASE_URL` if the gateway is using another port. Set `LOAD_OUTPUT` to write JSON.

The generator measures full HTTP responses and reports nearest-rank percentiles. This run uses one hot candidate and a small roster on a shared host. It establishes a local baseline. The first-hour production load averages about 556 requests/s and would require a separate representative workload and capacity test. [Production scaling plan](../../docs/ARCHITECTURE.md)
