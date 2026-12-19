# ADR 0001. Local topology

Use one shared TypeScript build with independently deployed service roles. Each service receives credentials for its own PostgreSQL database. Cross-service integration occurs through HTTP and durable broker queues. Allocation and delivery workers are separately deployed. Redis holds shared operational state. Private object storage holds source files.

Outbox events are retained after confirmation. Consumers acknowledge only after their inbox and durable effects commit. An interrupted outbox update can produce redelivery. External effects use stable operation identities and status reconciliation.
