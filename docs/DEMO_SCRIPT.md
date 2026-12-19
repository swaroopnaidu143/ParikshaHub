# Walkthrough outline

Aim for 2 minutes 45 seconds. Use the isolated assessment project and only synthetic users.

| Time | Show |
| --- | --- |
| 0:00–0:25 | Portal and service diagram. Point out ownership of fees, allocations, scoring and released snapshots. |
| 0:25–1:25 | Sign in as the scenario candidate. Show the application, confirmed fee, assignment, downloadable admit card and published result. Show revision history and the changed-mark explanation if the cohort has a correction. |
| 1:25–2:15 | Run scenario 4, or show its recorded execution. Show the card batch cursor and the worker's real container restart, then the completed batch with distinct credentials. |
| 2:15–2:45 | Show the actual invariant checker output, the fixture coverage and the final scenario report. |

The [final walkthrough](../reports/assessment/walkthrough.webm) shows the deployed service paths, the candidate application and published result, a newly queued card batch with an actual killed and replaced worker, and live invariant checks. The [browser transcript](../reports/assessment/browser-run.txt) records the checks used to generate it.

## Executable commands

Start a fresh isolated review project, then run Scenario 4 and the live invariant audit. In PowerShell, use `npm.cmd` if the local execution policy blocks the `npm.ps1` shim; this avoids changing machine policy.

```powershell
$env:WEB_PORT='8107'
$env:PARIKSHA_IMAGE='parikshahub-official:verification'
docker compose -p parikshahub-official -f docker-compose.yml -f docker-compose.assessment.yml up -d --build --wait
$env:BASE_URL='http://localhost:8107'
npm.cmd run scenario -- 4
npm.cmd run invariants:check
```

For the full Docker-only suite, first set `WEB_PORT` to an unused port and start the same assessment Compose project, then run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/assessment-docker.ps1 -Scenario all -Project parikshahub-review -EvidenceDirectory reports/assessment-docker
```

The wrapper performs the real Scenario 12 service outage and restores both containers. The [recorded walkthrough](../reports/assessment/walkthrough.webm) is 40.92 seconds and can be expanded with the architecture and test evidence using this outline.