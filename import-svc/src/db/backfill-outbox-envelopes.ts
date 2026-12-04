/** The 1.x -> 2.0.0 outbox backfill, declared as data so a unit test catches drift. */
export const BACKFILL_OUTBOX_ENVELOPES_SQL = `BEGIN;

-- 003-backfill-outbox-envelopes.sql — contracts 1.x -> 2.0.0 for import.outbox.
-- Apply after 002-import-outbox.sql and before starting the relay on
-- @ecom/contracts 2.0.0 / @ecom/messaging 0.6.0.
--
-- 1.x buildEventEnvelope dual-wrote \`topic\` and \`eventType\` alongside \`type\`,
-- and 1.x readers defaulted a missing \`version\` to 1 and a missing
-- \`idempotencyKey\` to \`id\`. The 2.0.0 eventEnvelopeSchema is strict and
-- canonical-only: the relay publishes the stored envelope byte-for-byte, so a
-- pending 1.x row would go on the wire unchanged and be rejected by every
-- 2.0.0 consumer. Rewrite the stored bytes into the canonical shape.
--
-- Published and failed rows are delivery history / operator work, not pending
-- work, so they are left exactly as they were.
--
-- The replacement is built from an explicit key list, so no legacy alias can
-- survive. \`id\` and \`type\` come from the row's authoritative columns, which
-- 002's checks already pin to the envelope, so those checks keep holding.
-- \`timestamp\`, \`producer\` and \`payload\` are carried over untouched: every 1.x
-- producer wrote them, and inventing new ones would change the event.
--
-- Idempotent: the predicate matches only rows that still carry a legacy alias
-- or lack a canonical field. A second run updates zero rows.

UPDATE import.outbox
   SET envelope = jsonb_build_object(
         'id',             event_id::text,
         'type',           COALESCE(
                             NULLIF(envelope->>'type', ''),
                             NULLIF(envelope->>'topic', ''),
                             NULLIF(envelope->>'eventType', ''),
                             event_type
                           ),
         'version',        CASE
                             WHEN jsonb_typeof(envelope->'version') = 'number'
                               THEN envelope->'version'
                             ELSE '1'::jsonb
                           END,
         'timestamp',      envelope->'timestamp',
         'producer',       envelope->'producer',
         'idempotencyKey', COALESCE(
                             NULLIF(envelope->>'idempotencyKey', ''),
                             NULLIF(envelope->>'id', ''),
                             event_id::text
                           ),
         'payload',        envelope->'payload'
       )
 WHERE status = 'pending'
   AND envelope IS NOT NULL
   AND (
         envelope ? 'topic'
      OR envelope ? 'eventType'
      OR COALESCE(envelope->>'type', '') = ''
      OR jsonb_typeof(envelope->'version') IS DISTINCT FROM 'number'
      OR COALESCE(envelope->>'idempotencyKey', '') = ''
       );

-- Verification after the cutover — expect 0 rows:
-- SELECT count(*) FROM import.outbox
--  WHERE status = 'pending'
--    AND (envelope ? 'topic' OR envelope ? 'eventType'
--         OR COALESCE(envelope->>'type', '') = ''
--         OR jsonb_typeof(envelope->'version') IS DISTINCT FROM 'number'
--         OR COALESCE(envelope->>'idempotencyKey', '') = '');

COMMIT;
`;
