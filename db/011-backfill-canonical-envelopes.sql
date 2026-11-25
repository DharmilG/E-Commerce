BEGIN;

-- 011-backfill-canonical-envelopes.sql — 1.x -> 2.0.0 outbox envelopes.
-- Apply after 007-catalog-outbox.sql, once, and before the relay runs against
-- @ecom/contracts 2.0.0. Safe to re-run: a second pass updates zero rows.
--
-- The relay publishes the stored envelope verbatim; consumers now validate it
-- with contracts 2.0.0, whose schema is strict and requires `type`, `version`
-- and `idempotencyKey` while rejecting the 1.x `topic`/`eventType` aliases.
-- Pending rows written before the cutover still carry the old shape. Rewriting
-- them here is the only place legacy envelopes are translated — readEventEnvelope
-- deliberately no longer has a dual-read fallback.
--
-- `type` comes from the row's own `event_type` column rather than from a legacy
-- JSON alias: it is NOT NULL, constrained to the two topics catalog publishes,
-- and already the value the `outbox_envelope_type_matches` CHECK compares against.
-- Inventing a timestamp or producer would change what the event says, so those
-- fields (and the payload) are carried across untouched.

WITH backfill AS (
  SELECT
    o.id,
    jsonb_build_object(
      'id', o.event_id::text,
      'type', o.event_type,
      'version', COALESCE(NULLIF(o.envelope -> 'version', 'null'::jsonb), '1'::jsonb),
      'timestamp', o.envelope -> 'timestamp',
      'producer', o.envelope -> 'producer',
      'idempotencyKey', COALESCE(
        NULLIF(o.envelope ->> 'idempotencyKey', ''),
        o.envelope ->> 'id',
        o.event_id::text
      ),
      'payload', o.envelope -> 'payload'
    ) AS envelope
  FROM catalog.outbox AS o
  WHERE o.status = 'pending'
    AND (
      NOT (o.envelope ? 'type')
      OR NOT (o.envelope ? 'version')
      OR NOT (o.envelope ? 'idempotencyKey')
      OR o.envelope ? 'topic'
      OR o.envelope ? 'eventType'
    )
)
UPDATE catalog.outbox AS o
SET envelope = b.envelope
FROM backfill AS b
WHERE o.id = b.id
  AND o.envelope IS DISTINCT FROM b.envelope;

COMMIT;
