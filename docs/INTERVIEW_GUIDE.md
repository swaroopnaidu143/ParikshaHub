# Interview guide

- **Payment idempotency.** Explain the simulated provider commit before timeout, signed callbacks, reconciliation against provider truth, and separate examiner fee and refund ledgers.
- **Allocation.** Describe stable priority, explicit waitlists, hard accommodations, partial unique indexes for active candidates and slot numbers, and the capacity trigger.
- **Worker recovery.** Sketch the failure before commit and the failure after commit. Explain why cursor advancement, row locking and content-addressed artefacts allow retry.
- **Attendance and publication.** Show an accepted sheet moving to review when a newer absence arrives. Explain draft scoring, generation checks, the seal, atomic release and immutable history.
- **Schema evolution and replay.** Explain why old consumers bind the V1 routing key and why the new consumer projects both versions while comparing aggregate revision.
- **Notifications.** Explain the difference between submission, a provider receipt, logical once-only delivery and a real-world handset guarantee.
- **Performance.** Describe the original measurements, the result read path, the current authentication round trip and what a representative multi-host capacity test would require.
- **AI assistance.** The implementation, investigation and tests were developed with AI coding assistance. Walk through actual evidence and code ownership rather than memorizing a feature list.
