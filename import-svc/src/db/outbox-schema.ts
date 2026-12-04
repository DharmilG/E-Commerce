/** The import outbox DDL, declared as data so a unit test catches drift. */
export const IMPORT_OUTBOX_SQL = `BEGIN;

-- Transactional outbox for product.imported. The relay publishes the stored
-- envelope; the row status and the event commit or roll back together.
CREATE TABLE IF NOT EXISTS import.outbox (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid NOT NULL UNIQUE,
  aggregate_type varchar(50)  NOT NULL,
  aggregate_id   uuid         NOT NULL,
  event_type     varchar(100) NOT NULL,
  envelope       jsonb        NOT NULL,
  status         varchar(20)  NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','published','failed')),
  attempts       integer      NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error     text         NULL,
  locked_until   timestamptz  NULL,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  published_at   timestamptz  NULL,
  CONSTRAINT outbox_aggregate_type_check CHECK (aggregate_type = 'product'),
  CONSTRAINT outbox_event_type_check CHECK (event_type = 'product.imported'),
  CONSTRAINT outbox_envelope_type_matches CHECK (envelope->>'type' = event_type),
  CONSTRAINT outbox_envelope_id_matches CHECK (envelope->>'id' = event_id::text),
  CONSTRAINT outbox_aggregate_matches_envelope
    CHECK (envelope->'payload'->>'productId' = aggregate_id::text)
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending
  ON import.outbox (created_at) WHERE status = 'pending';

COMMIT;
`;
