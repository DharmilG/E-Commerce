BEGIN;

-- 4. search_documents identity = (document_type, id)                      [srch-004]
-- 001 declared PRIMARY KEY (id) and then added a separate unique index on
-- (document_type, id) purely to give `ON CONFLICT (document_type, id)` an
-- arbiter. That left two competing uniqueness rules on one table: the upsert can
-- only catch the composite one, so an id already held by a *different* document
-- type escaped as a hard 23505 on the primary key — a failure no retry can
-- clear, because the row it refuses to overwrite belongs to another entity.
-- The composite key is the contract the indexer was always written against, and
-- it is what makes the cross-type case an insert instead of an error.
--
-- Safe to re-run: the constraint is dropped by name when present and rebuilt.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'search.search_documents'::regclass
      AND conname = 'search_documents_pkey'
  ) THEN
    ALTER TABLE search.search_documents DROP CONSTRAINT search_documents_pkey;
  END IF;
END $$;

-- Redundant once the primary key covers exactly these two columns; the upsert's
-- arbiter is the primary key index itself.
DROP INDEX IF EXISTS search.search_documents_type_id_key;

ALTER TABLE search.search_documents
  ADD CONSTRAINT search_documents_pkey PRIMARY KEY (document_type, id);

COMMIT;
