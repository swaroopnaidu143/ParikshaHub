# Fresh-clone Docker acceptance evidence

Clone source commit: `3492e313343d2d6a4870254c7b590061e5ecdea7`.

The Docker-only runner completed all 18 scenarios against this clean clone: `powershell -ExecutionPolicy Bypass -File scripts/assessment-docker.ps1 -Scenario all -Project parikshahub-finalcheck -EvidenceDirectory reports/assessment-docker` with `WEB_PORT=8108` and image `parikshahub-final-verified:local`. The per-scenario JSON files below contain each actual result.

- 18/18 scenarios: PASS.
- `npm run lint`: passed.
- `npm run typecheck`: passed for API and web projects.
- `npm test`: 13 passed.
- `npm run build`: passed; the web bundle was produced.
- Worker scaling reached two healthy admit-card and two healthy scoring replicas. The extra replica containers were stopped after the check.

The production gateway remains non-root and read-only. The container Vitest process needed root because Vite writes a temporary config bundle. The first scale attempt omitted `WEB_PORT`, so Docker refused to claim the already-used 8097 port. Retrying with port 8108 succeeded; the original 8097 demo remained healthy. The original all-scenario project was then stopped with volumes preserved. The current isolated project, `parikshahub-recovery`, uses new volumes on port 8108. Timed crash-recovery retests passed: [Scenario 4 and 11 measurements](../recovery-duration/).

[Final container and readiness snapshot](containers.txt).
A later fresh-volume Scenario 11 retest passed with the new recovery timing instrumentation; the full 18-scenario clean-clone records above are preserved from the original aggregate run.
