# Outbox / processed_events retention (inf-008)

Every producer and consumer accumulates rows forever while the Kafka topics
keep only 3–30 days. This sweep prunes terminal rows once no redelivery can
still arrive, one scheduled job per store.

```powershell
node scripts/retention/sweep.mjs --dry-run   # print every statement, touch nothing
node scripts/retention/sweep.mjs --store cart
pnpm retention:sweep                         # all stores, config order
pnpm test:local                              # stack-free policy/idempotency tests
```

## Stores and windows

| Store | Tables pruned | Window | Reason |
|---|---|---|---|
| auth (Postgres) | `auth.outbox` | 7d | `user.registered` retention |
| cart (Postgres) | `cart.outbox` | 7d | `cart.updated` |
| cart (Postgres) | `cart.processed_events` | 30d | longest consumed topic is `order.created` |
| catalog (Postgres) | `catalog.outbox` | 7d | `product.updated` / `category.updated` |
| catalog (Postgres) | `catalog.processed_events` | 30d | `order.created` |
| order (Postgres) | `"order".outbox` | 30d | `order.created` / `order.status.updated` |
| import (Postgres) | `import.outbox` | 7d | `product.imported` |
| search (Postgres) | `search.processed_events` | 7d | product/category/blog topics |
| notify (Postgres) | `notify.processed_events` | 30d | `order.created` / `order.status.updated` |
| cms (Mongo) | `ecom_cms.cms_outbox` | 7d | `cms.updated` / `blog.updated` |

The policy lives in `config.mjs`. `validateStores()` fails if any window is
shorter than the longest topic retention that can write the table — a longer
window is safe, a shorter one is data loss.

## Why only terminal rows

- `pending` rows are committed domain changes whose events have not left the
  service. Deleting one loses an event permanently.
- `failed` rows are parked for an operator. Deleting one hides a lost event.
- Outbox deletes are therefore `status = 'published' AND published_at < cutoff`.
- `processed_events` has no status; its `processed_at` row means the side
  effect already committed, so an old one is safe to remove.

## Index prerequisite

The sweep assumes timestamp indexes. Two were absent from the service DDL:
no outbox table indexes `published_at`, and `notify.processed_events` has no
`processed_at` index. Because the service repos are out of scope for this task,
the sweep creates the missing ones with `CREATE INDEX IF NOT EXISTS` before the
first delete. The other index names match the existing DDL exactly, so those
statements are no-ops. Every delete is bounded by `LIMIT 1000` and orders by the
indexed timestamp, so no transaction holds a long lock.

## Scheduling

`crontab` has exactly one line per store, staggered across a ten-minute window.
A repeated run is a no-op: the second pass matches zero rows. Batches stop as
soon as a pass deletes fewer than the batch size.

## Unverified here

There is no Postgres or Mongo instance in this environment, so the acceptance
check — a backdated row pruned and a recent one surviving in every store, twice
in a row — is **UNVERIFIED**. The cutoff arithmetic, statement shapes, table
coverage and idempotency predicate are covered by `scripts/retention.test.mjs`.
