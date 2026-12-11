# ADR 0001: Use PostgreSQL (`SKIP LOCKED`) as the delivery queue

## Status
Accepted

## Context
hookrelay needs a durable background queue for forwarding webhook deliveries with delayed retries, lease recovery after worker crashes, and safe concurrency when running multiple worker instances. A common choice in Node.js stacks is Redis with BullMQ.

## Decision
Use PostgreSQL as both the primary datastore and the job queue. The worker claims due deliveries using a single `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)` statement with a 30-second `lockedUntil` lease and a 1-second polling interval.

## Consequences
### Positive
- **Transactional outbox:** Ingesting an event and inserting one `PENDING` delivery per enabled destination happen inside a single ACID transaction. An accepted webhook can never be written to the database without also being queued, and vice versa.
- **Zero extra infrastructure:** Self-hosting only requires PostgreSQL and Node.js. There is no Redis instance to deploy, secure, monitor, or back up.
- **Queryable queue state:** The dashboard reads pending, succeeded, and dead deliveries directly from the same tables without synchronizing state between a broker and a database.

### Trade-offs
- **Polling latency:** A 1-second poll adds up to ~1 second of delivery latency compared to Redis pub/sub or blocking pops.
- **Database load at high throughput:** Frequent polling and row updates compete with application reads and writes. At high scale (tens of thousands of deliveries per minute), moving claiming to a dedicated broker or partitioned queue table would be warranted. For a self-hosted webhook relay with moderate traffic, simplicity and transactional guarantees outweigh raw queue throughput.