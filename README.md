# hookrelay

[![CI](https://github.com/nickycalvindo/hookrelay/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nickycalvindo/hookrelay/actions/workflows/ci.yml)

A self-hosted webhook relay. It receives webhooks, verifies their signatures, stores them exactly as received, and forwards them to one or more destinations with retries, backoff, a dead-letter state and manual replay. The queue is PostgreSQL itself: no Redis, no broker.

<!-- Demo GIF (20 s): record and add as docs/demo.gif -->

## Why

When a webhook endpoint fails, events are lost without anyone noticing. One provider event often has to reach several internal services, and each of them would otherwise need its own signature checks, retries and duplicate handling. hookrelay does those jobs once, in one place.

## Architecture

```mermaid
sequenceDiagram
    participant P as Provider
    participant A as App (Next.js)
    participant DB as PostgreSQL
    participant W as Worker
    participant D as Destination
    P->>A: POST /api/ingest/{slug} (raw body)
    A->>A: verify signature on raw bytes
    A->>DB: insert event + one delivery per enabled destination (one transaction)
    A-->>P: 202 (200 for duplicates, 401 invalid, 413 too large)
    loop every 1s
        W->>DB: claim due deliveries (FOR UPDATE SKIP LOCKED, 30s lease)
        W->>W: SSRF check after DNS resolution
        W->>D: signed POST (Standard Webhooks, 10s timeout)
        W->>DB: record attempt + transition (SUCCEEDED / retry / DEAD)
    end
```

- **Ingest** (`POST /api/ingest/[slug]`): bodies over 256 KiB get `413`. Verification supports Standard Webhooks (with several signatures for key rotation and a ±5 min tolerance), GitHub (`x-hub-signature-256`) and `NONE`. All comparisons are constant-time. Invalid requests are stored as `FAILED` for inspection and never fanned out.
- **Idempotency**: `webhook-id` / `x-github-delivery` is unique per source. A duplicate gets `200` and creates no new deliveries.
- **Worker**: a separate Node process that polls every second, claims batches of 10, and on `SIGTERM` stops claiming and finishes in-flight requests. It logs a heartbeat.
- **Retries**: max 8 attempts, backoff `random(0, min(1h, 5s · 2^(n-1)))`. Retries on network errors, timeouts, `408`, `429` (honouring `Retry-After`) and `5xx`; any other `4xx` or exhausted attempts move the delivery to `DEAD`.
- **Replay**: replaying a `DEAD` or `SUCCEEDED` delivery creates a new delivery linked by `replayOfId`. History is never changed.

## Delivery semantics

- **At-least-once.** A worker crash after the HTTP call but before the database update causes a redelivery. Receivers should deduplicate on the `webhook-id` header.
- **No ordering guarantee** between events.
- **Lease-based claiming.** A claimed delivery holds `lockedUntil = now() + 30s`. The HTTP timeout is 10s, so a lease only expires if a worker crashes; expired leases are claimed again.

## Security

- Signatures are verified against the raw request bytes with `crypto.timingSafeEqual`.
- Every outgoing request is signed with the destination's own `whsec_` secret (Standard Webhooks).
- **SSRF guard:** destination URLs must be `http`/`https`, contain no credentials, and resolve to a public address. The check runs when a URL is saved and again at send time after DNS resolution, which blocks DNS rebinding. `ALLOW_PRIVATE_DESTINATIONS=true` lifts this for local and Docker development only.
- **Dashboard auth:** a single admin. `ADMIN_PASSWORD_HASH` (scrypt) comes from the environment; the session is a signed `HttpOnly`, `SameSite=Lax` cookie checked in `src/proxy.ts`. `/api/ingest/*` and `/api/health` stay public.

## Run with Docker Compose

```sh
cp .env.example .env   # set ADMIN_PASSWORD_HASH and SESSION_SECRET (see comments in the file)
docker compose up --build
```

This starts `postgres`, `app` (http://localhost:3000, runs migrations on start), `worker`, and `demo-receiver` (http://localhost:4000, answers ~40% of requests with `500` so retries are visible). Inside Compose, point a destination at `http://demo-receiver:4000/`.

Keep `ADMIN_PASSWORD_HASH` in single quotes in `.env`; otherwise Compose tries to expand the `$` characters.

Send a signed sample event to a source:

```sh
npm run send-test-event -- --slug <source-slug>
```

## Local development

Requires Node 24 and PostgreSQL 16.

```sh
npm install
cp .env.example .env
docker compose up -d postgres
npx prisma migrate dev
npm run db:seed        # optional: one demo source + destination
npm run dev            # dashboard on http://localhost:3000
npm run worker         # in a second terminal
```

`GET /api/health` returns `200 {"status":"ok"}` when the database is reachable and `503` otherwise.

## Testing

| Command | What it runs |
|---|---|
| `npm test` | Unit tests (pure functions, no I/O) |
| `npm run test:integration` | Integration tests against a real Postgres at `DATABASE_URL_TEST` |
| `npm run test:all` | Both |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |

Integration tests reset the `DATABASE_URL_TEST` database (`prisma migrate reset --force`) and refuse to run if it equals `DATABASE_URL`. Outbound HTTP goes to a local fake receiver, never a mocked `fetch`. CI runs every command above plus `npm run build` against a `postgres:16` service.

## Trade-offs

- **Secrets are stored in plaintext** in the database. Encryption at rest is the first roadmap item.
- **Polling, not notifications.** The worker polls every second, so delivery can lag by up to ~1s. `LISTEN/NOTIFY` would cut that at the cost of more moving parts.
- **No ordering.** Retries and parallel workers mean events can arrive out of order.

## Out of scope

Multi-tenancy, teams and RBAC; payload transformation or filtering rules; ordering guarantees; secret encryption at rest; retention jobs; rate limiting on ingest; email or Slack alerts; a hosted SaaS deployment.

## Roadmap

1. Encrypt signing secrets at rest.
2. Retention jobs for old events and attempts.
3. Rate limiting on ingest.
4. Alerts (email / Slack) when deliveries go `DEAD`.

## Use of AI tools

This project was built with help from Claude Code (Anthropic) for implementation, tests, and documentation drafts. Design decisions, review and every commit are the author's.
