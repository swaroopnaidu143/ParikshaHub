# Official scenario verification evidence

The [assessment matrix](../../docs/TRACEABILITY.md) links each requirement to its implementation, executable scenario and JSON result. The official session initially produced 17 passing scenarios and exposed a service-level configuration error in the V1/V2 rollout. The isolated Application service was recreated with its assessment producer enabled, and scenario 17 then passed. The initial transcript and focused retest are retained alongside the scenario evidence.

- [Seeded scan stress](stress/scenario-07.json) repeated a 16-action sequence of resume, chunk retry, completion retry and conflicting-chunk rejection against a live batch. Exactly two accepted source sheets remained.
- [Docker worker restart counts](worker-restarts.txt) capture the earlier assessment project after testing. Its scoring container had been explicitly stopped and started again for the outage test, so the persisted killed and replacement instance IDs in [scenario 11](scenario-11.json) are the restart evidence for that run.
- [Direct database constraints](constraints.txt) exercised three forbidden seat insertions and a duplicate sheet score inside transactions that rolled back.
- [Live invariant checker](invariants.json) inspected I1 through I10. Its privacy checks exercised owner, other-candidate and unauthenticated access against three existing resources.
- [Vitest](unit-run.txt) covers allocation permutations and transitions, key changes, normalisation, event schema validation and HTTP scoping.
- [Browser transcript](browser-run.txt) verifies candidate registration and application, board access, and the official walkthrough.
- [Walkthrough recording](walkthrough.webm) lasts 40.92 seconds and shows the candidate's application and published result, a real card-worker replacement after SIGKILL, and live audit findings.
- [Database diagnosis](performance-diagnostics.txt) captures the exact isolated PostgreSQL lookup plan, configured connection pooling, authentication round trip, Redis rate-limit use and a container resource snapshot.
- [Primary matched workload](../load-tests/assessment-result-lookup.json) returned 2,000 successful results at concurrency 40. [Outage workload](../load-tests/assessment-scoring-outage.json) returned 500 successful results with Examination and Scoring stopped.
- Card metrics are available under [card-performance](card-performance/).

- [Fresh-clone Docker run](clean-clone/acceptance.md) contains all 18 scenario outputs from the isolated clone and the final container snapshot.
- [Timed recovery reruns](recovery-duration/) measure the persisted-checkpoint-to-completion interval for Scenarios 4 and 11. The accompanying context records the fixture isolation attempt and clean retest.

- [Repository scan](security-scan.txt) records the secret-pattern scan and required schema/lockfile presence.
