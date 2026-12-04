-- 002 — canonicalize pending notify.outbox envelopes (contracts 1.x -> 2.0.0).
--
-- Contracts 2.0.0 requires type/version/idempotencyKey and rejects the 1.x
-- topic/eventType aliases. A pending row written by a 1.x producer would be
-- dead-lettered by the relay until it looks canonical. This applies the same
-- normalization the old readEventEnvelope did at read time: version defaults
-- to 1, idempotencyKey to the event id, and the event name comes from the first
-- alias present. Only pending rows change; published/failed rows are audit
-- history and stay byte-for-byte as written.
--
-- The WHERE clause matches only 1.x-shaped envelopes, so a second run finds
-- nothing to change and the migration is safe to re-apply.

BEGIN;

DO $backfill$
BEGIN
  -- notify-svc publishes no Kafka events today, so a clean database has no
  -- outbox. Skip rather than fail the deploy where none exists.
  IF to_regclass('notify.outbox') IS NULL THEN
    RETURN;
  END IF;

  EXECUTE $update$
    UPDATE notify.outbox
       SET envelope = jsonb_build_object(
             'id', envelope->>'id',
             'type', COALESCE(envelope->>'type', envelope->>'eventType', envelope->>'topic'),
             'version', COALESCE(envelope->'version', '1'::jsonb),
             'timestamp', envelope->>'timestamp',
             'producer', envelope->>'producer',
             'idempotencyKey', COALESCE(envelope->>'idempotencyKey', envelope->>'id'),
             'payload', envelope->'payload'
           )
     WHERE status = 'pending'
       AND envelope IS NOT NULL
       AND envelope ? 'id'
       AND (   envelope->>'type' IS NOT NULL
            OR envelope->>'eventType' IS NOT NULL
            OR envelope->>'topic' IS NOT NULL)
       AND (   NOT (envelope ? 'version')
            OR NOT (envelope ? 'idempotencyKey')
            OR envelope ? 'eventType'
            OR envelope ? 'topic')
  $update$;
END
$backfill$;

COMMIT;
