# ParikshaHub

A local government recruitment examination platform for the fictional Saptagiri State Recruitment Board. All accounts, provider activity and applicant records are synthetic.

## Start locally

Run this command from the repository root with Docker Engine and Docker Compose.

```sh
docker compose up --build
```

When Docker Engine is responsive, stop only redundant ParikshaHub verification projects before running one stack. Compose `stop` preserves named volumes and evidence:

```powershell
docker compose -p parikshahub-final -f docker-compose.yml -f docker-compose.assessment.yml stop
docker compose -p parikshahub-outstanding -f docker-compose.yml -f docker-compose.assessment.yml stop
docker compose up -d --build --wait
```

The two stop commands were attempted during the current runtime incident but did not return because Docker's API was timing out. They have not been reported as successful.

After Compose reports all services healthy, open [the local portal](http://localhost:8097). Compose applies migrations and seeds three examination slots and seven roles. Inspect [gateway readiness](http://localhost:8097/readyz) and run `docker compose ps` to check the stack. Set `WEB_PORT` if necessary.

**Current local-runtime status (December 20, 2026):** Docker Desktop's Linux VM recorded a global OOM kill and subsequent containerd/Docker API timeouts. PostgreSQL logged an unclean shutdown and automatic recovery. At the latest check, the Docker Engine would answer `docker info` but hung on container-list and stop requests; no application URL is currently verified as responding. This is a host/runtime incident, not a passing deployment. See the [recovery diagnosis](reports/assessment/recovery-diagnosis.md) and [verification limits](docs/FINAL_REPORT.md). Do not start additional Compose projects until Docker Engine listing works again.

The Compose file sets memory ceilings of 384 MiB per API/worker container, 768 MiB for PostgreSQL, 512 MiB for RabbitMQ, 192 MiB for Redis and 384 MiB for MinIO. These limits cap one full local stack at about 6 GiB. PostgreSQL readiness checks all six service databases; application/examination readiness also waits for the object bucket to be prepared.

| Role | Demo email |
| --- | --- |
| Candidate | candidate@demo.pariksha.test |
| Board administrator | board@demo.pariksha.test |
| Finance officer | finance@demo.pariksha.test |
| Scanning hub operator | scanner@demo.pariksha.test |
| Subject expert | expert@demo.pariksha.test |
| Manual reviewer | reviewer@demo.pariksha.test |
| Recruiting department | department@demo.pariksha.test |

The local demo password is `ParikshaDemo2026!` for every role.

## Verify

With Node.js 24 LTS and Compose running:

```sh
npm ci
npm test
npm run scenarios
node scenarios/recovery.mjs
npm run audit
npx playwright install chromium
npm run test:e2e
npm run load
```

The live runner creates synthetic applicants and publishes two revisions. Run it in a demo project without unrelated exam activity. Repeating a successful run adds two more immutable revisions. Set `BASE_URL` for a different port.

Set `WALKTHROUGH_FIXTURE` to a local JSON path when running the live scenario and invariant audit. With the same fixture and `RECORD_VIDEO=1`, Playwright records the browser walkthrough. The fixture contains only synthetic identifiers.

The scanner supplies source images and machine-read answers. Reviewers resolve unreadable and ambiguous scans. Candidates can download admit cards as PDFs with online verification QR codes.

## Official assessment runner

Use the [isolated Compose procedure](docs/operations.md) before these commands. The normal demonstration does not enable the assessment clock, destructive merit-projection drill or worker kill controls.

```sh
npm run scenario -- 1
npm run scenario -- 4
npm run scenario:all
npm run invariants:check
npm.cmd test
npm.cmd run test:e2e
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```

The number-specific commands and the aggregate runner save JSON evidence under `reports/assessment` by default and return a nonzero exit code for a failed or partial run. The PowerShell Docker wrapper can drive the same runner without host-installed Node.

Scenario 7 also creates a synthetic scanner fixture. To independently interrupt, resume and duplicate uploads against the real ingestion API, set `BASE_URL` to the assessment gateway and run:

```powershell
$env:BASE_URL='http://localhost:8107'
npm.cmd run scanning-hub -- --fixture reports/assessment/scanning-hub-fixture.json --chunk-bytes 512 --interrupt-at 1300 --fail-every 3 --duplicate-batches 2 --seed 20261221
```

The simulator writes `scanning-hub-checkpoint.json` after every committed chunk. Resume that batch using its recorded UUID and the same fixture: `npm.cmd run scanning-hub -- --fixture reports/assessment/scanning-hub-fixture.json --batch-id <uuid> --interrupt-at -1`. To route a deliberately invalid image through quarantine, add `--corrupt-index 1`; use a fresh isolated database if the fixture candidate's scoring run is still needed. After a full scenario run, randomized I4 actions against the live database run with `I4_FIXTURE=reports/assessment/scanning-hub-fixture.json`, `I4_SEED=20261221`, and `npm.cmd run test:live:i4`. The all-scenario runner writes `correlation-trace.json`, including producer events, downstream inbox receipts and durable job records.

## Documentation

- [Requirements and decisions](docs/REQUIREMENTS.md)
- [Solution and service ownership](docs/solution.md)
- [Architecture and scale](docs/ARCHITECTURE.md)
- [Event catalogue and recovery](docs/events.md)
- [OpenAPI contract](docs/openapi.yaml)
- [Operations](docs/operations.md)
- [Final assessment report](docs/FINAL_REPORT.md)
- [Final compliance audit](docs/COMPLIANCE_AUDIT.md)
- [Demo script](docs/DEMO_SCRIPT.md)
- [Interview guide](docs/INTERVIEW_GUIDE.md)
- [Traceability](docs/TRACEABILITY.md)
- [Progress](docs/PROGRESS.md)
- [Verification reports and walkthrough](reports/verification/README.md)

Assessment results and limitations are in [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md), with scenario-by-scenario evidence in [docs/TRACEABILITY.md](docs/TRACEABILITY.md). The verified local walkthrough recording is [reports/assessment/walkthrough.webm](reports/assessment/walkthrough.webm).
