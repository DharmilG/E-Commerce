BEGIN;

-- 005-backfill-1x-envelopes.sql — contracts 2.0.0 cutover for auth.outbox.
-- Apply after 004-password-reset-tokens.sql and before starting the 2.0.0 relay.
--
-- @ecom/contracts 2.0.0 validates with a strict schema: `type`, `version` and
-- `idempotencyKey` are required and the 1.x aliases `topic`/`eventType` are
-- rejected as unknown keys. Rows still pending at cutover were written by
-- messaging 0.2.0, whose buildEventEnvelope dual-wrote those aliases, so the
-- relay would publish an envelope that 2.0.0 consumers refuse.
--
-- Published rows are deliberately untouched: rewriting an event that was
-- already delivered would change its identity in the log. Failed rows are also
-- left alone — they are parked and never retried.
--
-- Idempotent: the WHERE clause matches only envelopes that still carry 1.x
-- shape. After one run no row matches, so a re-run is a no-op. The replacement
-- is built from an explicit key list, so no alias can survive the rewrite.
-- The event's id and type come from the row's authoritative columns, which the
-- 003 checks already keep equal to the envelope; version defaults to 1 and a
-- missing idempotencyKey falls back to the event id, matching what 1.x's
-- readEventEnvelope used to supply at read time.

UPDATE auth.outbox
   SET envelope = jsonb_build_object(
         'id',             event_id::text,
         'type',           event_type,
         'version',        CASE
                             WHEN envelope ? 'version' THEN envelope->'version'
                             ELSE '1'::jsonb
                           END,
         'timestamp',      envelope->'timestamp',
         'producer',       envelope->'producer',
         'idempotencyKey', COALESCE(NULLIF(envelope->>'idempotencyKey', ''), event_id::text),
         'payload',        envelope->'payload'
       )
 WHERE status = 'pending'
   AND (
         envelope ? 'topic'
      OR envelope ? 'eventType'
      OR NOT (envelope ? 'version')
      OR NOT (envelope ? 'idempotencyKey')
       );

-- Verification after the cutover — expect 0:
-- SELECT count(*) FROM auth.outbox
--  WHERE status = 'pending'
--    AND (envelope ? 'topic' OR envelope ? 'eventType'
--         OR NOT (envelope ? 'version') OR NOT (envelope ? 'idempotencyKey'));

COMMIT;
