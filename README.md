# ParikshaHub

A local government recruitment examination platform for the fictional Saptagiri State Recruitment Board. All accounts, provider activity and applicant records are synthetic.

## Start locally

Run this command from the repository root with Docker Engine and Docker Compose.

```sh
docker compose up -d --build --wait
```

Resume the saved assessment project on the original machine with its existing containers and volumes:

```powershell
docker compose -p parikshahub-stable ps --all
curl.exe -fsS http://localhost:8113/readyz
# If the saved containers are stopped:
docker compose -p parikshahub-stable start --wait --wait-timeout 300
```

A fresh clone uses [port 8097](http://localhost:8097) by default. Compose applies migrations and seeds three examination slots and seven roles. Inspect `/readyz` and `docker compose ps` after startup. The saved assessment project uses [port 8113](http://localhost:8113). See the [final report](docs/FINAL_REPORT.md) for the recorded runtime checks and [recovery diagnosis](reports/assessment/recovery-diagnosis.md) for the earlier Docker VM incident.

Use `docker compose up -d --no-recreate --scale admit-card-worker=2` in a fresh-clone project to add a card worker. Wait for healthy workers with `docker compose ps admit-card-worker`. The deployment uses local Docker under the updated hiring instructions.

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

The simulator writes `scanning-hub-checkpoint.json` after every committed chunk. Resume with `npm.cmd run scanning-hub -- --fixture reports/assessment/scanning-hub-fixture.json --batch-id <uuid> --interrupt-at -1`. Add `--corrupt-index 1` to verify quarantine in an isolated test database. For live I4, set `PARIKSHA_API_URL` to the assessment gateway, `I4_FIXTURE` to the scanner fixture generated against that same database, and `I4_SEED` to the reproducible seed. Run `npm.cmd run test:live:i4`. The all-scenario runner writes `correlation-trace.json` with producer events, downstream inbox receipts and durable jobs.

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

Assessment results and limitations are in [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md), with scenario-by-scenario evidence in [docs/TRACEABILITY.md](docs/TRACEABILITY.md). The [local preview](reports/assessment/walkthrough.webm) is 41 seconds. Record the submission walkthrough using the [demo script](docs/DEMO_SCRIPT.md) and add its viewable Drive or Loom link here before submission.
