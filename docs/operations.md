# Local operations

```sh
docker compose up --build
docker compose ps
```

The regular portal binds to localhost port 8097. Database initialization creates six owner databases and restricts cross-service CONNECT. Migrations run during startup. Object storage is private. Existing data is retained when services restart.

## Isolated assessment

```sh
export WEB_PORT=8107 PARIKSHA_IMAGE=parikshahub-official:verification
docker compose -p parikshahub-official -f docker-compose.yml -f docker-compose.assessment.yml up -d --build --wait
BASE_URL=http://localhost:8107 ASSESSMENT_PROJECT=parikshahub-official npm run scenario:all
```

Set those environment variables with PowerShell assignment on Windows. Use fresh named volumes for a full run. Running all scenarios uses a single synthetic cohort and their published revisions. Use a fresh project for reruns that mutate the global exam roster. The standard demo on 8097 can remain running.

A reviewer who uses Docker without host Node can run the isolated workflow inside the gateway container. Set the same Compose project, file overrides and environment above.

```sh
docker compose -p parikshahub-official -f docker-compose.yml -f docker-compose.assessment.yml exec -T   -e BASE_URL=http://localhost:3000 -e EVIDENCE_DIR=/tmp/pariksha-evidence gateway npm run scenario -- 4
docker compose -p parikshahub-official -f docker-compose.yml -f docker-compose.assessment.yml exec -T   -e BASE_URL=http://localhost:3000 gateway npm run invariants:check
docker compose -p parikshahub-official -f docker-compose.yml -f docker-compose.assessment.yml cp gateway:/tmp/pariksha-evidence ./reports/assessment-docker
```

The in-container runner has no Docker socket. For scenario 12, set ASSESSMENT_DOCKER_HANDSHAKE to a new path in /tmp in the gateway container. The runner writes the .requested marker once results are visible. Through a separate host Compose command, stop the isolated examination and scoring-worker containers and write the .stopped marker using gateway exec. The runner proves examination is unavailable and probes 12 live result lookups, then writes the .verified marker. Restart both containers with Compose. The host PowerShell wrapper automates this exchange.

Use a distinct project name and port when comparing fresh-clone behavior. Only the scenario-specific merit projection is deliberately deleted by the runner. The immutable result rows remain intact.

## Worker recovery and scaling

Workers can be independently replicated with Compose --scale. A card batch or scoring job keeps its cursor in PostgreSQL. If a worker dies after object storage writes and before the transaction commits, the next worker overwrites the same private versioned key and advances the cursor. A scoring job stages one raw mark per cursor and publishes a final run in a single commit after checking the input generation. Draft scoring produces no publishable run.

Check scenario JSON, worker logs, queue counts and the invariant checker before retiring any failed job. The simulator has a synthetic clock and stable effect keys. It models rate limiting and silent drops, and must not be used as an external delivery guarantee.

## Load tests and troubleshooting

### Docker Desktop memory and recovery

Local Docker Desktop is capped at about 7.58 GiB. One complete Compose stack now has an approximate 6 GiB hard memory ceiling: Node services/workers 384 MiB each, PostgreSQL 768 MiB, RabbitMQ 512 MiB, Redis 192 MiB, MinIO 384 MiB. The health dependencies require all six service databases; application and examination readiness also waits for object-bucket initialization. These are container ceilings, not measured memory utilization.

On December 20, 2026, Docker's WSL VM recorded a global OOM and killed a container process. Containerd event handling then timed out and the Docker API stopped answering container-list requests. PostgreSQL separately logged an unclean shutdown and completed crash recovery. The OOM victim was logged as `MainThread` and has not been conclusively mapped to a specific service, so the direct Postgres process death is not asserted. See [recovery evidence](../reports/assessment/recovery-diagnosis.md).

Only after the Docker API is responsive, stop redundant known assessment projects without deleting volumes, then run one clean application stack:

```powershell
docker compose -p parikshahub-final -f docker-compose.yml -f docker-compose.assessment.yml stop
docker compose -p parikshahub-outstanding -f docker-compose.yml -f docker-compose.assessment.yml stop
docker compose up -d --build --wait
docker compose ps
Invoke-WebRequest http://localhost:8097/readyz
```

The stop commands were attempted during the incident but the engine timed out. Do not start additional assessment projects while listing/stopping is unhealthy. This recovery sequence was not yet verified end to end.

Make a clean comparison with the same route, fixture size, host concurrency and request count. Use the fixture email generated by a published assessment scenario with LOAD_EMAIL, and set LOAD_PATH to /api/results/me. The existing baseline uses 2,000 authenticated requests at concurrency 40. A fresh Compose VM can take time to pull dependencies and seed databases. Check the actual AMQP listener if services wait for RabbitMQ.

Available checks include npm run lint, npm run typecheck, npm test, npm run test:e2e and npm run invariants:check. See the [final report](FINAL_REPORT.md#github-publication) for repository publication and the remaining submission steps.

## Scanning-hub simulator and randomized I4

After `scenario:all`, Scenario 7 writes a synthetic fixture at `reports/assessment/scanning-hub-fixture.json`. The independent CLI logs in as the documented scanner demo role and uploads to the real batch-ingestion API. From PowerShell:

```powershell
$env:BASE_URL='http://localhost:8107'
npm.cmd run scanning-hub -- --fixture reports/assessment/scanning-hub-fixture.json --chunk-bytes 512 --interrupt-at 1300 --fail-every 3 --duplicate-batches 2 --seed 20261221
```

`--interrupt-at` truncates a real HTTP chunk body; the CLI retries from the durable batch offset. `--fail-every N` injects a truncation on the Nth chunk attempt. `--duplicate-batches N` creates independent manifests over identical sheet content and checks canonical IDs. `--corrupt-index N` replaces the Nth image with unreadable bytes and verifies quarantine. Every acknowledged chunk updates `reports/assessment/scanning-hub-checkpoint.json`. If the process is stopped between chunks, rerun with the same fixture and `--batch-id` from that checkpoint; it resumes from the API's committed offset. `--seed` fixes generated image bytes. Avoid the corrupt option before a scoring test unless the reviewer is prepared to resolve the resulting manual-review item.

The randomized I4 property test runs against the same live APIs and database, after the scenario fixture exists:

```powershell
$env:PARIKSHA_API_URL='http://localhost:8107'
$env:I4_FIXTURE='reports/assessment/scanning-hub-fixture.json'
$env:I4_SEED='20261221'
npm.cmd run test:live:i4
```

It uses eight fast-check runs with 5–10 generated operations each, logs the seed and generated sequences, interrupts uploads, repeats chunk/manifest/completion requests, creates duplicate batch IDs, replays a duplicate event and retries scoring. Each action checks canonical sheet counts, the I4 audit and scoring-row count.

## Worker scaling

The assessment stack can run independent replicas without scaling the API services:

```powershell
$env:WEB_PORT='8117'
$env:PARIKSHA_IMAGE='parikshahub-final:local'
docker compose -p parikshahub-review -f docker-compose.yml -f docker-compose.assessment.yml up -d --scale admit-card-worker=2 --scale scoring-worker=2
docker compose -p parikshahub-review -f docker-compose.yml -f docker-compose.assessment.yml ps
```

To observe actual restart recovery, run `npm.cmd run scenario -- 4` or `npm.cmd run scenario -- 11` against this project. For a complete correlated lifecycle and all scenario checks, run the PowerShell wrapper with `-Scenario all`; it injects the Scenario 12 service outage and restores the workers/services before returning.

## Cost boundary and production planning envelope

The local assessment has **$0 infrastructure spend** beyond the candidate's existing computer, internet and electricity. No cloud, paid API or vendor account is used. For a production planning discussion only, a deliberately broad **US$8,000–20,000 per month (approximately ₹6.6–16.6 lakh at an assumed ₹83/US$)** budget envelope is a starting hypothesis, not an AWS quote or a measured capacity bill. It assumes a Mumbai-region, three-AZ deployment with roughly 20–40 API/worker compute nodes, managed multi-AZ PostgreSQL, a three-node broker, replicated Redis, object storage retaining up to twelve months of 200,000 assumed 1-MB scans per night (about 73 TB before compression/lifecycle policies), CDN/network transfer, monitoring, backups and redundancy. It excludes SMS/WhatsApp message fees, tax, support plans, identity/document vendors, unusually large egress and data retention beyond a year. Real node sizes and service count must follow a representative capacity test and a current region-specific estimate in the [AWS Pricing Calculator](https://calculator.aws/); the actual charges vary by service, size, storage, request count and data transfer. See provider pricing pages for [EC2](https://aws.amazon.com/ec2/pricing/on-demand/), [RDS PostgreSQL](https://aws.amazon.com/rds/postgresql/pricing/), [S3](https://aws.amazon.com/s3/pricing/), [Amazon MQ](https://aws.amazon.com/amazon-mq/pricing/) and [ElastiCache](https://aws.amazon.com/elasticache/pricing/). This estimate is not authorization to purchase infrastructure.
