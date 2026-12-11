# ADR 0002: Guarantee at-least-once delivery instead of exactly-once

## Status
Accepted

## Context
Webhook delivery crosses network boundaries between the hookrelay worker and external HTTP endpoints. A worker process can crash, lose database connectivity, or have its 30-second lease expire *after* the destination has already received and processed the HTTP request, but *before* hookrelay records the `SUCCEEDED` transition in PostgreSQL.

## Decision
Guarantee **at-least-once delivery** and never attempt distributed exactly-once delivery. Every outgoing request is signed with Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`), where `webhook-id` remains stable for the delivery so downstream receivers can deduplicate safely.

## Consequences
### Positive
- **No silent data loss:** Every verified event is guaranteed to be retried until the destination returns `2xx`, returns a permanent `4xx`, or exhausts the 8-attempt budget and lands in `DEAD` for manual inspection and replay.
- **Simple, crash-safe worker logic:** Claiming uses a lease (`lockedUntil = now() + 30s`) that is comfortably longer than the 10-second HTTP timeout. If a worker dies mid-flight, another worker automatically reclaims the delivery once the lease expires without needing distributed locks or two-phase commits.

### Trade-offs
- **Receivers must be idempotent:** Downstream services must track processed `webhook-id` values (or make their handlers naturally idempotent) to handle rare redeliveries after crashes or manual replays.
- **No ordering guarantee:** Retries with exponential backoff and concurrent workers mean later events can be delivered before earlier ones that encountered transient errors.