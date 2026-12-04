BEGIN;

-- 006-cart-outbox-canonical-envelope.sql — 1.x -> 2.0.0 envelope backfill.
-- Apply after 005-cart-settings-audit-role.sql, before the relay starts with
-- @ecom/messaging 0.6.0 / @ecom/contracts 2.0.0.
--
-- 1.x buildEventEnvelope dual-wrote `topic` and `eventType` alongside `type`,
-- and 1.x readers defaulted a missing `version` to 1 and a missing
-- `idempotencyKey` to `id`. 2.0.0's eventEnvelopeSchema is strict and
-- canonical-only, and the relay publishes the stored envelope byte-for-byte:
-- a pending 1.x row would go on the wire unchanged and be rejected by every
-- 2.0.0 consumer. Rewrite the stored bytes of pending rows into the canonical
-- shape. Published and failed rows are delivery history, not pending work, so
-- they are left exactly as they were.
--
-- Idempotent: the predicate matches only rows that still carry a legacy alias
-- or are missing a canonical field. A second run updates nothing.

UPDATE cart.outbox
   SET envelope =
       (envelope - 'topic' - 'eventType')
       || jsonb_build_object(
            -- The row check already pins `type` to `event_type`; the aliases
            -- are only a fallback for a row written before that constraint.
            'type', COALESCE(envelope->'type', envelope->'topic', envelope->'eventType'),
            'version', COALESCE(envelope->'version', '1'::jsonb),
            'idempotencyKey', COALESCE(envelope->'idempotencyKey', envelope->'id')
          )
 WHERE status = 'pending'
   AND (
         envelope ? 'topic'
      OR envelope ? 'eventType'
      OR NOT (envelope ? 'type')
      OR NOT (envelope ? 'version')
      OR NOT (envelope ? 'idempotencyKey')
       );

COMMIT;
