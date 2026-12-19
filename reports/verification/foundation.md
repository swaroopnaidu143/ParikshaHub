# Foundation verification

December 19, 2026, Windows host using Docker Desktop Linux containers.

- A Windows workspace dependency shim reached the first Linux build and produced `node.exe: not found`. Excluding all nested `node_modules` corrected the Docker context.
- The initial PostgreSQL shell bootstrap failed before creating service databases. Replacing it with repeatable SQL and reapplying it created six roles and databases. The SQL reported six successful CONNECT revocations.
- Default registry access for the MinIO image failed at Docker Hub and Quay. The pinned public ECR image pulled and started successfully.
- Vitest 4.1.12 reported 3 files and 7 tests passed. The allocation property test uses seed 20261219 and 300 generated instances.
- The direct dependency upgrade removed the initial critical npm audit findings. Further runtime evidence is recorded separately after execution.
