# catalog-svc database migrations

Apply in filename order. Every file is one transaction and is safe to re-run
unless noted. `002` is a development fixture, not a migration — it is applied by
`pnpm db:seed` behind `CATALOG_ALLOW_FIXTURE_SEED=true` and never in production.

| File | What it owns |
|---|---|
| `001-catalog-schema.sql` | Products, variants, options, images, discounts, categories, brands |
| `003-stock-reservations.sql` | Stock ledger, holds and the expiry sweep's state |
| `004-badges-and-card-settings.sql` | Badges and product-card settings |
| `005-product-option-card-placement.sql` | Where an option renders on the card |
| `006-order-created-consumer.sql` | `catalog.processed_events`, the consumer's dedupe table |
| `007-catalog-outbox.sql` | Transactional outbox and its envelope/row agreement CHECKs |
| `008-product-import-source.sql` | Import provenance |
| `009-refund-restock-status.sql` | Refund restock state |
| `010-product-popularity.sql` | Derived popularity counters |
| `011-backfill-canonical-envelopes.sql` | 1.x → 2.0.0 envelope rewrite (details below) |
| `012-product-reviews.sql` | Moderated product reviews and their product/status indexes |

## The 2.0.0 envelope cutover (`011`)

`@ecom/contracts` 2.0.0 made the event envelope canonical-only: `type`,
`version` and `idempotencyKey` are required, and the 1.x `topic`/`eventType`
aliases are rejected by the strict schema. `@ecom/messaging` 0.6.0 writes the
canonical shape for new rows, but rows already sitting in `catalog.outbox` still
hold what 0.5.0 wrote. `011` rewrites those pending rows in place before the
relay drains them.

The rules it follows:

- Only `status = 'pending'` rows are touched. `failed` rows are parked by the
  relay and are not on a publish path; an operator resetting one to `pending`
  after the cutover must backfill it first.
- `type` is taken from the row's `event_type` column, not from any alias inside
  the JSON. That column is NOT NULL, restricted to the two topics catalog
  publishes, and is already what `outbox_envelope_type_matches` checks — so the
  rewrite cannot make a row disagree with itself.
- `version` defaults to `1` and `idempotencyKey` to the event id when absent,
  which is exactly what 1.x `readEventEnvelope` used to supply at read time.
  The reader no longer does this; the stored row now carries it explicitly.
- `timestamp`, `producer` and `payload` are copied across unchanged. Rejected
  alternative: synthesising a timestamp from `created_at` or guessing a producer
  would silently change what the event claims happened.
- A row is only updated when it still looks like 1.x and the rebuilt envelope
  differs from the stored one, so re-running the file is a no-op.

### Verify after applying

```sql
-- Must return 0 once every pending row is canonical.
SELECT count(*) AS legacy_pending
FROM catalog.outbox
WHERE status = 'pending'
  AND (
    NOT (envelope ? 'type')
    OR NOT (envelope ? 'version')
    OR NOT (envelope ? 'idempotencyKey')
    OR envelope ? 'topic'
    OR envelope ? 'eventType'
  );
```

`test/outbox.e2e-spec.ts` asserts the shape of envelopes written *after* the
cutover; the backfill itself is plain SQL and has not been executed against a
live Postgres in this cutover (the database is unavailable in this environment).
