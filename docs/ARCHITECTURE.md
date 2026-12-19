# Architecture

```mermaid
flowchart LR
  U[React portal] --> G[Express gateway]
  G --> R[(Redis rate limiter)]
  G --> A[Application]
  G --> L[Allocation]
  G --> E[Examination]
  G --> P[Results]
  G --> N[Notifications]
  A --> AD[(Application DB)]
  L --> LD[(Allocation DB)]
  E --> ED[(Examination DB)]
  P --> PD[(Results DB)]
  N --> ND[(Notification DB)]
  A --> S3[(Private S3 objects)]
  E --> S3
  A --> Q[RabbitMQ]
  L --> Q
  Q --> AW[Allocation worker]
  AW --> LD
  Q --> E
  E --> Q
  Q --> P
  P --> Q
  Q --> NW[Notification worker]
  NW --> ND
  A --> SIM[Provider simulator]
  E --> SIM
  NW --> SIM
  SIM --> SD[(Simulator DB)]
  P -->|Publication seal API| E
```

One TypeScript build serves independent process roles. Services receive credentials for their own databases. PostgreSQL initialisation revokes public CONNECT. Workers use the owning service's database. End users receive images through authorised service routes. MinIO's private local bucket is reachable on the Compose network.

```mermaid
sequenceDiagram
  participant C as Candidate
  participant A as Application
  participant P as Provider
  participant Q as RabbitMQ
  C->>A: Initiate charge
  A->>A: Commit intent and outbox
  A->>P: Charge stable candidate key
  P--xA: Charge commits and response is lost
  P->>A: Send signed callback, possibly duplicated
  A->>P: Query status
  A->>A: Commit ledger and outbox under candidate lock
  A->>Q: Publish PaymentConfirmed with confirm
```

The callback signature is a hex HMAC-SHA256 of the JSON array containing the callback UUID, operation key, status and minor-unit amount. A finance user can reconcile manually. Scheduled reconciliation also queries pending payment intents. The provider owns the authoritative financial state and must retain stable operation identities across network failures.

Examination scores a consistent cohort under an advisory lock. A database trigger versions mutations to the inputs. When publication becomes due, Results obtains a durable examination seal. The seal blocks scoring-input changes until Results commits its immutable release, selection pointer, and outbox event. A results worker closes the seal through a persistent cleanup record. API calls on either side are retryable. Revocation checks always query authoritative state and use no-store.

## Scaling constraints

- Two million result reads per hour average roughly 556/s. Size for peak demand, cache immutable candidate payloads by revision, and serve the publication pointer strongly consistently.
- Nine hundred thousand card downloads in 48 hours average roughly 5.2/s. Render versioned PDFs ahead of demand and serve through private object URLs. Keep credential verification online.
- Batch 200,000 nightly scans using digest checking, private multipart uploads, per-batch manifests and isolated review queues. Score shifts in chunks, then stage and seal an entire cohort before promoting the release.
- Preserve the allocator's global policy under parallelism. Partition independent district groups or stage a validated plan before per-seat batched persistence.
- Target at least 500 successful deliveries/s before retry overhead. SMS at 100/s supplies at most 180,000 messages in 30 minutes. Provision additional channel capacity and measure receipt success.
- Use independent backups, TLS, audit retention, per-service broker identities, prefix-scoped S3 credentials and monitored database replicas before production. The assessment stack uses one instance of each dependency.
