# ParikshaHub

A local government recruitment examination platform for the fictional Saptagiri State Recruitment Board. All accounts, provider activity and applicant records are synthetic.

## Start locally

Run this command from the repository root with Docker Engine and Docker Compose.

```sh
docker compose up --build
```

Open [the local portal](http://localhost:8097). Compose applies the migrations and seeds three examination slots and seven roles. Inspect [gateway readiness](http://localhost:8097/readyz) and use `docker compose ps` to check all containers. Set `WEB_PORT` if necessary.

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
```

The number-specific commands and the aggregate runner save JSON evidence under `reports/assessment` by default and return a nonzero exit code for a failed or partial run. The PowerShell Docker wrapper can drive the same runner without host-installed Node.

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
