# tst-001 — live event-flow harness

`pnpm e2e:flow` is a one-command integration gate. It does not mock a service:
it starts the real Nest processes against the running compose stack, drives a
real checkout over HTTP, and reads each downstream side effect from its own
store (Postgres, Mongo, SQS/Mailpit, Kafka).

```powershell
cd E:\E-Commerce\ecom-infra
pnpm e2e:flow                          # developer mode: skip exits 0
pnpm e2e:flow -- --no-up               # skip instead of starting a down stack
pnpm e2e:flow -- --keep-services       # debug: leave the seven processes up
pnpm e2e:flow -- --require-live        # CI mode: SKIP or NOT RUN exits non-zero
E2E_REQUIRE_LIVE=1 pnpm e2e:flow       # same mode via environment
```

## Developer mode vs CI mode

| Mode | SKIP | NOT RUN | FAIL | Exit |
|---|---|---|---|---|
| default (`pnpm e2e:flow`) | printed reason | printed by the ledger | printed | 0 unless a FAIL occurred |
| `--require-live` / `E2E_REQUIRE_LIVE=1` | hard failure | hard failure | hard failure | 1 if anything was skipped, not run, or failed; 0 only when every named assertion passed |

The distinction is deliberate: a developer without Docker gets a friendly skip,
but CI must never call that a green gate. This command exercises the strict
skip path without stopping a shared stack:

```powershell
$env:E2E_FORCE_STACK_DOWN='1'; pnpm e2e:flow -- --no-up --require-live
```

`.github/workflows/integration.yml` is the integration job that uses the strict
mode.

## What it does

1. **Dependencies.** Reads `docker compose ps --all --format json`. All six
   containers must be `running (healthy)`. By default the harness runs
   `docker compose up -d` first if one is down; `--no-up` skips instead. If the
   daemon is unreachable or a container stays unhealthy it prints
   `SKIP <reason>` and exits **0** in developer mode — no flow is attempted;
   in `--require-live` mode the same skip exits **1**. Set
   `E2E_FORCE_STACK_DOWN=1` to exercise that path without stopping a shared
   stack.
2. **Topics.** Requires the declared `order.created`, `order.created.dlq`,
   `product.updated` and `cart.updated` topics (`pnpm topics:provision`); a
   missing topic is a printed skip, not a silent pass.
3. **Services.** Before launching, the four consumer groups are rebased to
   their topics' current log end so a stale backlog cannot satisfy or stall an
   assertion. Then the harness builds only a missing `dist/` (gitignored in
   every service repo) and starts auth, catalog, cart, order, analytics, notify
   and search as plain Node processes with their compiled entrypoints. CMS and
   import are not in the chain: neither produces nor consumes `order.created`.
   Each `/health` is polled with a bounded timeout; a service that never gets
   healthy is a FAIL. notify's shipped migration is applied idempotently to
   create its observation tables.
4. **Seed + flow.** Registers a throwaway user, grants that one account the
   admin role in `auth.user_roles`, inserts one active product with stock and
   PATCHes it through the catalog admin API (so `product.updated` really goes
   through the outbox → relay → search path). It then creates a user cart and
   POSTs `/api/v1/checkout` with a unique idempotency key.
5. **Assertions.** Each step is recorded by name. The end-of-run ledger prints
   `PASS`, `FAIL`, `SKIP` or `NOT RUN` for every named assertion, so a step that
   never executed is never mistaken for one that passed.

## Assertion ledger

| Assertion | Source of truth |
|---|---|
| compose dependencies healthy | compose `ps` health |
| kafka topics provisioned | `kafka-topics.sh --list` |
| service: auth / catalog / cart / order / analytics / notify / search | each `:port/health` |
| seed: product has stock | `catalog.products.stock = 7` |
| event: product.updated published | `catalog.outbox.status = published` for the product |
| search: product document indexed | `search.search_documents` row for the product id |
| cart: active cart created | exactly one active `cart.carts` row for the user |
| checkout: order confirmed with captured payment | `"order".payments.status = captured` |
| event: order.created published | `"order".outbox.envelope` + `status = published` |
| event observed by cart / catalog / notify / analytics | a `processed_events` claim for the event id in each service store |
| cart converted once | exactly one converted cart for the user |
| catalog commit once | exactly one committed `catalog.stock_reservations` row for the order |
| notify job written once | exactly one `notify.email_logs` row with key `event:<eventId>` |
| notify email delivered | Mailpit API contains a message naming the order |
| analytics fact once | exactly one `ecom_analytics.order_events` doc for the order |
| duplicate delivery: no second side effect | replay the identical envelope; wait for all four group offsets to advance; re-count every side effect |
| dlq: no new dead letters | `kafka-get-offsets` on **all 22** declared `.dlq` twins before and after |

Any FAIL makes the command exit non-zero. A new DLQ offset, a missing event, or
a side-effect count that moves on replay are all hard failures.

## Environment

Defaults match the service `.env` files; override only when the local ports
differ.

| Variable | Default | Used for |
|---|---|---|
| `E2E_BASE_URL` | `http://127.0.0.1` | service URLs (ports are fixed per service) |
| `E2E_TIMEOUT_MS` | `45000` | bounded wait for each async effect |
| `POSTGRES_USER` | `ecom` | psql inside `ecom-pg` |
| `KAFKA_CONTAINER`, `KAFKA_BOOTSTRAP` | `ecom-kafka`, `localhost:9092` | Kafka CLI wrapper |

## Live defects the run exposes (no service repo was edited)

- **analytics-svc cannot boot unmodified.** `db/indexes.ts` puts `unique: true`
  on an `_id` index; Mongo rejects it with code 197 and the process exits before
  `/health`. The harness applies a logged, in-memory ESM load-hook shim that
  drops that one option for the run; the underlying service defect is not fixed
  by this repo.
- **analytics-svc omits `class-validator` from its manifest** even though its
  `ValidationPipe` dynamically imports it. The harness resolves the package
  from a sibling service's `node_modules` via an ESM resolve hook; no service
  files are changed.
- **notify-svc's `.env.example` uses a service key auth-svc rejects.** The
  harness passes auth's own `INTERNAL_SERVICE_KEY` as
  `NOTIFY_INTERNAL_SERVICE_KEY`, and supplies `AWS_ENDPOINT_URL` because
  `@ecom/messaging` reads that variable (not `SQS_ENDPOINT`).

These are harness-side environment compensations, not proof those defects are
resolved in the service repos.

## Why this shape

- **Real services over mocks.** The recorded defect was a stock-DTO mismatch
  that mocks hid; only a real catalog reserve + real consumer commits can catch
  it. Rejected: per-service fake clients.
- **Processes started by the harness, dependencies only ensured.** Compose owns
  containers; a Node child owns each service. Rejected: adding application
  containers to the shared compose file, which would change every service repo's
  deploy inputs.
- **Counts, not just existence.** At-least-once delivery means "one row exists"
  proves too little. Rejected: asserting `count >= 1` for side effects.
