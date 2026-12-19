# Requirements and decisions

The Saptagiri State Recruitment Board runs a local synthetic recruitment exercise at INR 500 per examination and INR 100 per objection. The latest hiring-manager email controls. Production data, public deployment and paid infrastructure are outside the local exercise. The conservative submission cutoff is December 20, 2026 at 17:00 IST.

| Issue | Local policy and production implication |
| --- | --- |
| 100 SMS/s versus 900,000 in 30 min | The target needs at least 500 successful deliveries/s before retries. SMS alone can cover at most 180,000. Use contracted parallel channel capacity and verify quotas before making the SLA. |
| Provider silence | A transport acknowledgement only means acceptance. Retry with the same stable provider key, reconcile against receipt status, and fall back on confirmed failure or receipt timeout. Exactly-once on a channel depends on provider retention and deduplication. |
| Callback versus status disagreement | Verify callback signatures and retain callbacks for audit. Authoritative gateway status confirms money movement. Keep conflicts actionable for finance and never regress a confirmed ledger entry. |
| Insufficient capacity | Persist an explicit waitlist. Never overbook. |
| Insufficient accessible seats | Accessibility, ground floor and scribe requirements are hard constraints. Preserve chronological priority among eligible candidates within the allocation policy. |
| Zero shift deviation | Use the overall mean, the value corresponding to a standardised score of zero. Compute population deviation over the locked cohort. |
| Completely tied merit | Compare normalised cents descending, wrong count ascending, date of birth ascending, then candidate UUID ascending. |
| Missing or unreadable sheet | Keep it unresolved until a reviewer accepts a replacement or the board records a reasoned disposition. Ambiguous uploads are review work. |
| Late attendance | Store attendance revision and reject stale updates. A changed roster requires a fresh scoring run. |
| Incomplete scoring | Block publication until every expected required sheet is terminal and every accepted sheet has been scored against the locked final key. |
| Published correction | Append a numbered snapshot with reason and lineage. Publish through the same gate and emit explicit revision events. |
| Duplicate or reordered events | Deduplicate by event ID in the business transaction. Apply aggregate versions where events represent replacement state and handle dependencies explicitly. |
| Global publication | Store an announced UTC instant. Reads enforce the time against the authoritative database clock. Distributed clients and notifications may observe availability at different times. |
| Cached credentials | Admit-card and selection verification checks the current authoritative revision and uses no-store. Downloaded copies can remain on devices after revocation. |

Raw scoring uses integer quarter points. Normalised marks are persisted in hundredths with ties rounded away from zero. A scoring version binds the roster, final key, accepted image references and normalisation run.
