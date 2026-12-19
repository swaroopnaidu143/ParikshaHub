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

## Official assessment repeat

| Run | Requests | Concurrency | HTTP 200 | Throughput | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original baseline | 2,000 | 40 | 2,000 | 47.64/s | 1,437.51 ms |
| One-query result lookup | 2,000 | 40 | 2,000 | 54.05/s | 1,377.09 ms |
| Examination and Scoring stopped | 500 | 20 | 500 | 28.12/s | 1,226.87 ms |

The repeat reduced measured p95 by 4.2% and increased completion throughput by 13.5%. The original lookup used multiple sequential PostgreSQL reads. The current lookup joins the publication pointer, release and candidate row in one statement. A live EXPLAIN used the record primary key for the pointer and candidate entry, chose a sequential scan for the six local releases, and executed in 4.698 ms. The gateway still authenticates through the Application service. Prisma's pool allows at most 12 connections per service process. Redis is used for authentication rate limiting. The workload remains an authenticated repeated lookup for one synthetic candidate. [Query plan and container resources](../assessment/performance-diagnostics.txt)

The timed card batch produced eight PDFs in 13.424 seconds with a real worker restart after card four. A separate live batch served 24 concurrent requests in 4.774 seconds while generation progressed. [Card generation](../assessment/card-performance/scenario-04.json) · [Concurrent downloads](../assessment/card-performance/scenario-06.json)

The result JSON also records p50, p95 and p99 for each run; the repeat returned p50 669.30 ms and p99 1,785.24 ms, while the scoring-service outage returned p50 600.79 ms and p99 1,678.40 ms. The timed recovery run recorded eight card artifacts in 36.624 seconds and a 29.530-second checkpoint-to-completion interval under local host contention. Scenario 11 recorded eight recovered marks in 16.761 seconds. These recovery intervals start when the runner first observes the durable crash checkpoint, and include polling and scheduler delay. See [recovery JSON](../assessment/recovery-duration/) and [timing context](../assessment/recovery-duration/measurement-context.txt).
