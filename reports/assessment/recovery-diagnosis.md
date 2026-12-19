# Docker/PostgreSQL recovery diagnosis

Collected December 20, 2026 (IST). This report records read-only host and Docker Desktop evidence. No volumes were deleted.

## Findings

1. Docker Desktop and its backend processes were running. `docker info` succeeded and reported Engine 29.10.1, 12 CPUs, `MemTotal=8,135,659,520` bytes (about 7.58 GiB), Docker root `/var/lib/docker`.
2. Windows performance counters showed host CPU between 98.3% and 100%; available physical memory varied between about 718 MiB and 2.1 GiB during sampling. A later two-second process delta did not identify a single dominant Windows process; the WSL VM is accounted as a shared `vmmemWSL` process.
3. C: had 475.5 GiB total and 251.8 GiB available. This rules out host C: disk exhaustion at the time sampled. Docker's internal filesystem free space was not accessible because its engine/API and WSL inspection were unavailable.
4. Docker Desktop VM kernel log `init.log.20261220-000749.741` says `wsl-bootstrap invoked oom-killer` at `2026-12-19T18:37:41.921Z`. `init.log` records `global_oom` at `18:37:49.254Z` and the kernel killed PID 30938 (`MainThread`) from container cgroup `.../docker/aacd52d99eff829bcef8c549f971bfd86d49e39715839987afc4696d80753a66`.
5. Immediately following, Docker VM logs recorded containerd `context deadline exceeded`, inactive TTRPC streams, and Docker API proxy `i/o timeout`. The host Docker Desktop log recorded `GET /images/json` and `GET /containers/json?all=true` with `No response from server (Headers Timeout Error)`. Docker CLI calls to list/inspect/stop the stack hung; `docker info` remained available.
6. PostgreSQL logs from the prior verification attempt show `database system was not properly shut down; automatic recovery in progress`, redo, checkpoint completion, and `database system is ready to accept connections`. During recovery it returned PostgreSQL error 57P03 (`database system is in recovery mode`), which caused application login failures. Later API checks timed out as the Docker control plane became unresponsive.

## Root cause and limits

The verified root cause of the platform outage is **Docker Desktop's WSL VM reaching global memory exhaustion while multiple Compose projects and verification workers were running**. That is supported by the kernel's global OOM record, Docker/containerd deadline errors, API proxy timeouts, near-saturated host CPU and low available host memory. C: disk exhaustion is ruled out. The kernel's OOM victim was a process named `MainThread`; available records do not map its container ID to a service name. Therefore we cannot claim PostgreSQL itself was the OOM victim. PostgreSQL's unclean-shutdown recovery is consistent with the VM/container runtime interruption, but a direct causal link from that specific OOM victim to the Postgres process is not independently proven.

The VM process snapshot contained many `containerd-shim`, `docker-init`, Node `MainThread`, PostgreSQL and RabbitMQ processes. Known ParikshaHub projects included the primary 8097 service, an earlier isolated 8108 service, `parikshahub-outstanding` on 8112, and `parikshahub-final` on 8113. The Docker API stopped returning full container listings, so the exact live container/project count at diagnosis could not be recovered.

## Safe recovery actions and current state

- Added per-container Compose memory ceilings: app/workers 384 MiB each, PostgreSQL 768 MiB, RabbitMQ 512 MiB, Redis 192 MiB, MinIO 384 MiB. The single-stack hard ceiling is about 6 GiB, leaving engine headroom within the reported 7.58 GiB Docker VM.
- PostgreSQL health now verifies all six service databases; dependent application readiness includes successful MinIO bucket preparation.
- Attempted `docker compose ... stop` and direct `docker stop`/`docker kill` only for the known failed `parikshahub-final` project. Calls did not return because the Docker API was not responding. No volumes, source trees, unrelated projects or global settings were changed.
- Stopping `parikshahub-outstanding` could not be safely confirmed because the engine cannot complete project/container listing or stop requests. No global Docker Desktop or WSL restart was performed, because that would interrupt projects outside this assessment.
- Latest tested app URLs (8097, 8108, 8112 and 8113) timed out. No local URL or candidate login is currently verified as working.

To continue, the owner must restore Docker Desktop/WSL engine responsiveness (a global restart may affect unrelated projects). Then run the project-specific Compose `stop` commands in README, verify the active project list, start a single stack with `docker compose up -d --build --wait`, and execute the scenario, invariant, scanner, I4 and trace checks. The Compose files parse successfully with `docker compose config --quiet`, but runtime changes remain unverified until that recovery.
