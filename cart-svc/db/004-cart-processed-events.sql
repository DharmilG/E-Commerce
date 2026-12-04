BEGIN;

CREATE SCHEMA IF NOT EXISTS cart;

-- 8. processed_events (consumer-side idempotency for cart-svc)
--
-- One row per Kafka event id whose side effect has been applied. The row is
-- claimed and the side effect applied in the *same* transaction, so:
--
--   * a committed row means "this event was processed, skip it";
--   * a rolled-back transaction leaves no row, so a redelivery retries the work.
--
-- The shape is the same one `search.processed_events` (003) and
-- `catalog.processed_events` (006) already have, because the claim itself now
-- lives in `@ecom/messaging` as `ProcessedEventsStore`. Only the DDL is ours.
--
-- Retention is not implemented yet. The index on processed_at exists so a
-- future sweeper can prune rows older than the longest possible redelivery
-- window (Kafka `retention.ms`, 7 days by default) without a full scan.
CREATE TABLE IF NOT EXISTS cart.processed_events (
  event_id     varchar(64)  NOT NULL,
  topic        varchar(64)  NOT NULL,
  processed_at timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT processed_events_pkey PRIMARY KEY (event_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_processed_events_processed_at
  ON cart.processed_events (processed_at);

COMMIT;
