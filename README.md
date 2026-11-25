# search-svc

Unified search service for the E-Commerce platform (:4090).

Features:
- Full-text search and prefix typeahead suggest across products, categories, and blogs.
- Denormalized read-model stored in PostgreSQL (`search.search_documents`) with GIN indexes on generated `search_vector`.
- Real-time event consumption from Apache Kafka (`product.updated`, `category.updated`, `blog.updated`, `product.imported`).
- Internal batch-ingest and statistics API for backfill, disaster recovery replay, and hermetic testing.
- Typeahead suggest cached in Redis (TTL 600s for default `limit=5`) with automatic corrupt cache eviction and PostgreSQL fallback.
- Keyset cursor pagination for full search with query-bound SHA-256 fingerprinting and stable `totalHits`.

## Local setup

Prerequisites:

- Node 24
- pnpm 11
- PostgreSQL on `localhost:5433` (database `ecom`, schema `search`)
- Redis on `redis://localhost:6379`
- Apache Kafka on `localhost:9092` (degraded dependency for readiness)

```bash
pnpm install --ignore-workspace
Copy-Item .env.example .env
pnpm start:dev
```

The service listens on `http://127.0.0.1:4090`.

### Database Schema Setup (Manual)

The two databases are **not** set up the same way, and the difference is the whole
point: the dev index is a read model that must match its sources, so nothing here
hand-authors a row into it.

```bash
# Development database — schema only. The index is populated by Kafka events and
# `pnpm search:reindex` in ../ecom-infra, never by a SQL fixture.
psql -h localhost -p 5433 -U ecom -d ecom -f db/001-search-schema.sql
psql -h localhost -p 5433 -U ecom -d ecom -f db/003-processed-events.sql
psql -h localhost -p 5433 -U ecom -d ecom -f db/004-search-documents-composite-pk.sql

# E2E test database — schema plus the fixed 12-document fixture the suites assert on.
psql -h localhost -p 5433 -U ecom -d postgres -c "CREATE DATABASE ecom_search_test;"
psql -h localhost -p 5433 -U ecom -d ecom_search_test -f db/001-search-schema.sql
psql -h localhost -p 5433 -U ecom -d ecom_search_test -f db/002-seed-search.sql
psql -h localhost -p 5433 -U ecom -d ecom_search_test -f db/003-processed-events.sql
psql -h localhost -p 5433 -U ecom -d ecom_search_test -f db/004-search-documents-composite-pk.sql
```

All four are idempotent, so re-running any of them is a no-op.

- `002-seed-search.sql` is **test-only**. It hand-authors ids that
  `../catalog-svc/db/002-seed-catalog.sql` assigns to different entity types, so
  applying it to the dev database writes category documents no source owns — and
  under the old `PRIMARY KEY (id)` it made the consumer's upsert of the colliding
  product id a fatal `23505` (`srch-004`).
- `003` creates `search.processed_events`, the consumer's dedupe table. Running
  without it makes `handleEvent` fail on the first mapped event with
  `relation "search.processed_events" does not exist`.
- `004` makes `(document_type, id)` the primary key, which is what
  `ON CONFLICT (document_type, id)` arbitrates. On a database that predates it the
  old unique index is dropped as part of the same transaction.

## API Endpoints

### Public Endpoints

- **`GET /api/v1/search/suggest?q=<string>&limit=<1..10>`**
  - Autocomplete typeahead returning matching categories, products, and blogs.
  - Headers: `Cache-Control: public, max-age=60, stale-while-revalidate=300`.
  - Caching: Redis cache-aside (TTL 600s for `limit=5`).
  - Error codes:
    - `400 QUERY_TOO_SHORT`: `q` missing or < 2 characters.
    - `400 QUERY_INVALID`: `q` > 100 characters or punctuation-only.
    - `400 INVALID_FILTER`: `limit` not an integer between 1 and 10, or unexpected parameters.

- **`GET /api/v1/search?q=<string>&type=<enum>&category=<slug>&minPrice=<num>&maxPrice=<num>&sort=<enum>&cursor=<string>&limit=<1..50>`**
  - Ranked full search with facet filtering and keyset cursor pagination.
  - Headers: `Cache-Control: public, max-age=30, stale-while-revalidate=30`.
  - Sort options: `relevance` (default), `price.asc`, `price.desc`, `newest`, `popular`.
  - Keyset cursor: Base64url JSON envelope bound to the canonical query fingerprint (`q`, `type`, `category`, `minPrice`, `maxPrice`, `sort`). Version 2 carries `type` as the first tie-breaker because document identity is `(document_type, id)`; version 1 cursors are rejected with `400 CURSOR_INVALID`.
  - Error codes:
    - `400 QUERY_TOO_SHORT`: `q` missing or < 2 characters.
    - `400 QUERY_INVALID`: `q` > 100 characters or punctuation-only.
    - `400 INVALID_FILTER`: invalid parameter, `minPrice > maxPrice`, price filters applied to non-products.
    - `400 CURSOR_INVALID`: malformed cursor or query/filter mismatch.
    - `503 SEARCH_UNAVAILABLE`: database connection failure.

### Internal Endpoints (requires `x-service-key`)

- **`POST /api/v1/search/internal/documents`**
  - Bulk ingestion of search documents (max 500 documents, max 1MB payload).
  - Idempotent upsert with stale-event rejection (`source_updated_at`).
- **`GET /api/v1/search/internal/stats`**
  - Aggregate statistics on total, active, and per-type document counts.
- **`GET /api/v1/search/internal/consumer-stats`**
  - Per-outcome event counters: `accepted`, `skipped`, `duplicate`, `ignored`,
    `invalid`, `dlq`. Process-local, reset on boot.
- **`GET /api/v1/search/internal/trending?limit=<1..20>`**
  - Read-only trending/curated source for the search palette. `limit` defaults
    to 8 and is strict (unknown parameters are rejected). Reads active
    documents from `search.search_documents`, ordered by `popularity DESC,
    document_type DESC, id DESC`; no ranking table or write is involved.
  - Returns `{ terms: string[], items: SearchResultItem[], generatedAt: string }`.
    `terms` are the item titles (the palette's trending-terms port); `items`
    reuse the public search item shape so the palette can render curated cards.
    `Cache-Control: no-store`.
  - Error codes: `401 SERVICE_KEY_INVALID`, `400 VALIDATION_FAILED` (bad
    `limit` or unknown parameter), `503 SEARCH_UNAVAILABLE` on DB failure.

## Event Consumption

Subscribed topics: `product.updated`, `category.updated`, `blog.updated`,
`product.imported` (group `search-svc`, manual commits).

Each record is classified against `@ecom/contracts` before any database work:

| Record | Action |
| --- | --- |
| Not JSON | `<topic>.dlq`, `reason: invalid-json`, committed |
| Bad envelope / bad payload | `<topic>.dlq`, `reason: invalid-envelope`/`invalid-payload`, committed, no retry |
| Unknown or unsubscribed type | counted as `ignored`, committed, warning |
| Valid, new event id | `search_documents` upsert + `processed_events` claim in one transaction |
| Valid, seen event id | counted as `duplicate`, committed, no write |
| Constraint violation that redelivery cannot repair (SQLSTATE `23505`) | `<topic>.dlq` (`index-constraint-violation`), committed, **no retry** — `src/events/index-errors.ts` |
| Infrastructure error | retries with 1/2/4/8/16s sleeps **truncated to a 20s total budget** (`retryBudgetMs`, against the consumer's 45s session timeout), then `<topic>.dlq` (`transient-exhausted`); the offset is committed only after the DLQ write succeeds |

Dedupe lives in `search.processed_events` (`db/003-processed-events.sql`), so a
redelivery is a no-op even when its payload looks newer than the stored row.

### DLQ replay

A record that cannot be indexed is parked in `<topic>.dlq` as a JSON envelope
written by the shared `KafkaDlqPublisher`:

```jsonc
{
  "source": { "topic": "product.updated", "partition": 0, "offset": "42" },
  "failedAt": "2026-10-31T10:00:00.000Z",
  "reason": "invalid-payload",        // invalid-json | invalid-envelope | invalid-payload | index-constraint-violation | transient-exhausted
  "error": "…",
  "originalPayload": { /* … */ },     // present when the body parsed but was rejected
  "rawValue": "…"                      // present for invalid-json, where nothing parsed
}
```

Once the cause is fixed (a corrected contract, a broker that came back, a poison
record you mean to retry), the replay tool re-publishes each dead letter back to
its **source topic** so the normal consumer path runs it again — you never
copy/paste from the DLQ:

```bash
pnpm build
pnpm replay:dlq                                   # every subscribed topic
pnpm replay:dlq -- --topic product.updated        # one source topic
pnpm replay:dlq -- --idle-ms 5000 --max 1000      # tune the drain window / cap
```

How it works and why it is safe:

- It reads `<topic>.dlq` from the beginning under a short-lived
  `search-svc-dlq-replay-*` group, so it never disturbs the live `search-svc`
  group's committed offsets.
- A record is replayed when it carries a recoverable body: `originalPayload`
  (re-published verbatim) or, failing that, `rawValue`. Records with no value,
  non-JSON values, a missing source topic, or a source topic that is itself a
  `.dlq` (a replay loop) are skipped and reported, never guessed at.
- The partition key is carried through, so ordering per aggregate is preserved.
- Re-running is harmless: an event the consumer already applied is deduped by
  `search.processed_events`, and one it never applied is exactly what you wanted
  re-sent. A producer rejection aborts the pass loudly rather than reporting a
  silently-short replay.

The interpretation lives in `src/events/dlq-replay.ts` (pure, unit-tested in
`test/dlq-replay.spec.ts`); `src/events/dlq-replay.cli.ts` is only the kafkajs
wiring around it.

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `4090` | HTTP port |
| `DATABASE_URL` | required | PostgreSQL connection string |
| `DATABASE_TEST_URL` | — | Target database for E2E tests (`*_test`) |
| `REDIS_URL` | `redis://localhost:6379` | Suggest cache; degraded dependency |
| `KAFKA_BROKERS` | `localhost:9092` | Comma-separated broker list |
| `INTERNAL_SERVICE_KEY` | dev default | `x-service-key` for `/internal/*` |

## Health Probes

- `GET /health` — liveness probe, returns `200 {"status":"ok"}`.
- `GET /health/ready` — readiness probe. PostgreSQL is critical; Redis and Kafka are degraded dependencies:
  - PostgreSQL down returns `503` with `status: "not_ready"`.
  - Redis or Kafka down returns `200` with dependency marked `down`.

## Gateway Configuration (Nginx)

Example Nginx rate-limiting reverse proxy configuration:

```nginx
limit_req_zone $binary_remote_addr zone=search_rate:10m rate=30r/s;

upstream search_backend {
    server 127.0.0.1:4090;
    keepalive 32;
}

server {
    listen 80;

    location /api/v1/search/ {
        limit_req zone=search_rate burst=50 nodelay;

        proxy_pass http://search_backend;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Request-ID $request_id;
    }
}
```

## Docker

```bash
docker build -t search-svc .
docker run --rm -p 4090:4090 \
  -e DATABASE_URL=postgresql://ecom:ecom-dev-only@host.docker.internal:5433/ecom \
  -e REDIS_URL=redis://host.docker.internal:6379 \
  -e KAFKA_BROKERS=host.docker.internal:9092 \
  search-svc
```

## Quality gates

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```
