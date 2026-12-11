# Architecture

hookrelay separates HTTP ingestion from outbound delivery using PostgreSQL as a transactional outbox and lease-based queue.

## Request and delivery flow

```mermaid
sequenceDiagram
    participant Provider
    participant App as Next.js App (/api/ingest)
    participant DB as PostgreSQL
    participant Worker as Delivery Worker
    participant Dest as Destination Endpoint

    Provider->>App: POST /api/ingest/[slug] (raw bytes + signature)
    App->>App: Read raw bytes (<= 256 KiB) & verify HMAC (timingSafeEqual)
    alt Invalid signature
        App->>DB: INSERT Event (verification=FAILED)
        App-->>Provider: 401 Unauthorized
    else Valid signature (or scheme=NONE)
        App->>DB: BEGIN TX: INSERT Event (dedupe on sourceId+externalId) + INSERT PENDING Deliveries
        App-->>Provider: 202 Accepted (or 200 OK if duplicate)
    end

    loop Every 1s
        Worker->>DB: Claim up to 10 due deliveries (FOR UPDATE SKIP LOCKED, lease 30s)
        Worker->>Worker: Resolve DNS & re-check SSRF guard
        Worker->>Dest: POST raw bytes + Standard Webhooks signature (10s timeout)
        Dest-->>Worker: HTTP response or network/timeout error
        Worker->>DB: TX: INSERT Attempt + transition Delivery (SUCCEEDED | PENDING+backoff | DEAD)
    end
```

## Module boundaries

- `src/app/`: Next.js App Router pages, Server Actions, and Route Handlers. Thin layer for input parsing, admin session checks, and rendering.
- `src/server/`: Pure domain logic (`signing`, `backoff`, `classify`, `url-guard`) and database services (`ingest`, `delivery`, `events`, `sources`). Never imports from `src/app/`.
- `src/worker/`: Standalone Node process polling PostgreSQL and handling graceful `SIGTERM` shutdown. Imports only from `src/server/`.