# Database Schema Management (cart schema)

This directory contains the hand-written SQL schema definitions and migrations for `cart-svc`.

## Ownership

- `cart-svc` strictly owns the `cart` PostgreSQL schema in the shared `ecom` database.
- Other services must never write to or directly query the `cart` schema.
- Cross-schema foreign keys are forbidden; internal relationships within `cart` use foreign keys where appropriate.
- The application role is `cart_app` (`NOLOGIN`, assumed with `SET LOCAL ROLE`). It owns no `cart` object. It has CRUD on the seven operational tables and `SELECT, INSERT` only on the append-only `cart.settings_audit` (migration 005).

## Apply Order

There is no migration runner in v1. Run the numbered scripts sequentially, once, in this order:

1. `001-cart-schema.sql` — Schema, carts, cart items, wishlists, wishlist items, partial unique indexes and the `set_updated_at` triggers.
2. `002-cart-settings.sql` — Runtime cart settings, the append-only settings audit log, and the guest-session unique index (with a duplicate preflight).
3. `003-cart-outbox.sql` — Transactional outbox for `cart.updated`, its partial pending index, and the two envelope/row consistency checks.
4. `004-cart-processed-events.sql` — Consumer-side event-id claims for the `order.created` handler.
5. `005-cart-settings-audit-role.sql` — Least-privilege `cart_app` role and table grants.
6. `006-cart-outbox-canonical-envelope.sql` — Contracts 2.0.0 envelope backfill for pending outbox rows. Apply **before** starting the relay with `@ecom/messaging` 0.6.0 / `@ecom/contracts` 2.0.0.

### PowerShell Apply Command

Execute with `ON_ERROR_STOP=1` so a failed script stops the sequence. The local container listens on port 5433:

```powershell
Get-ChildItem db/*.sql | Sort-Object Name | ForEach-Object {
  Get-Content $_.FullName | docker exec -i ecom-pg psql -U ecom -d ecom -v ON_ERROR_STOP=1
}
```

Or via a direct PostgreSQL client:

```powershell
Get-ChildItem db/*.sql | Sort-Object Name | ForEach-Object {
  psql "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f $_.FullName
}
```

## Verification Queries

All eight tables should exist:

```powershell
docker exec -i ecom-pg psql -U ecom -d ecom -c "SELECT table_name FROM information_schema.tables WHERE table_schema = 'cart' ORDER BY table_name;"
```

Expected: `cart_items`, `carts`, `outbox`, `processed_events`, `settings`, `settings_audit`, `wishlist_items`, `wishlists` (8 rows).

Confirm no pending row still carries a 1.x envelope after migration 006:

```powershell
docker exec -i ecom-pg psql -U ecom -d ecom -c @"
SELECT count(*) AS legacy_pending
  FROM cart.outbox
 WHERE status = 'pending'
   AND (envelope ? 'topic' OR envelope ? 'eventType'
        OR NOT (envelope ? 'type')
        OR NOT (envelope ? 'version')
        OR NOT (envelope ? 'idempotencyKey'));
"@
```

Expected `0`. A non-zero result means the backfill has not been applied or a producer is still dual-writing.

## Idempotency & Re-run Guarantee

Every script is safe to re-run while definitions match (`CREATE ... IF NOT EXISTS`, `ON CONFLICT ... DO NOTHING`, guarded `DO` blocks), and each migration runs inside one `BEGIN`/`COMMIT` so a failure leaves no partial schema change. Note the consequence: `CREATE TABLE IF NOT EXISTS` will not alter an existing table, so a changed shape always needs a new numbered migration (destructive resets are not a supported migration path).

Migration 006 is additionally data-idempotent: its `UPDATE` predicate only matches pending rows that still have a legacy alias or are missing a canonical field. A second run therefore changes zero rows.

## Contracts 2.0.0 envelope cutover (migration 006)

**What changed.** Contracts 2.0.0 accepts only the canonical envelope: `id`, `type`, `version`, `timestamp`, `producer`, `idempotencyKey`, `payload`. The 1.x aliases `topic` and `eventType` are gone, and the reader no longer defaults a missing `version` to `1` or a missing `idempotencyKey` to `id`. `@ecom/messaging` 0.6.0's `buildEventEnvelope` emits that shape for all new rows.

**Why a data migration is required.** The relay publishes the stored `envelope` column verbatim; it does not rebuild or validate it at publish time. A row written by the 1.x producer still has the two aliases, so after the repin it would be published unchanged and rejected by every 2.0.0 consumer (the schema is strict). The backfill rewrites those bytes once, at rest, before the relay can claim them.

**Scope.** Only `status = 'pending'` rows are rewritten. Published and failed rows are delivery history: changing them would not change what was already sent and would destroy the evidence of what went out. The rewrite drops `topic`/`eventType`, keeps `type`, `version`, `timestamp`, `producer`, `idempotencyKey` and `payload`, and fills `version`/`idempotencyKey` from the 1.x read defaults when absent. `id` and `type` remain pinned to the row's `event_id` and `event_type` by the checks from migration 003.

**Rejected alternatives.** A runtime fallback parser in cart-svc that normalizes old envelopes on read was rejected: it hides contract drift and would leave inconsistency in the stored row and on the wire. Rewriting published/failed rows was rejected for the history reason above. A destructive reset of the database was rejected because the outbox is the durable record of undelivered work.

**Reset (destructive, development only).** `docker exec -i ecom-pg psql -U ecom -d ecom -c "DROP SCHEMA cart CASCADE;"`, then re-apply 001 through 006 in order. This discards all carts and outbox rows.
