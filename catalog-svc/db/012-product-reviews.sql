-- cat-016: review submissions enter a moderation queue.
--
-- `001` already owns catalog.reviews: PDP ratings and the catalog `rating_desc`
-- sort read its `is_approved` flag. A second table for the new write path would
-- leave approved reviews invisible to those reads, so this migration widens the
-- existing table instead. `user_id` becomes nullable: legacy rows may carry an
-- author, but the new endpoint stores only what its request body contains.
ALTER TABLE catalog.reviews
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE catalog.reviews
  ADD COLUMN IF NOT EXISTS status varchar(16) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS moderated_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reviews_status_check' AND conrelid = 'catalog.reviews'::regclass
  ) THEN
    ALTER TABLE catalog.reviews ADD CONSTRAINT reviews_status_check
      CHECK (status IN ('pending', 'approved', 'rejected'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reviews_title_check' AND conrelid = 'catalog.reviews'::regclass
  ) THEN
    ALTER TABLE catalog.reviews ADD CONSTRAINT reviews_title_check
      CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 120);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reviews_body_check' AND conrelid = 'catalog.reviews'::regclass
  ) THEN
    ALTER TABLE catalog.reviews ADD CONSTRAINT reviews_body_check
      CHECK (char_length(body) BETWEEN 1 AND 2000);
  END IF;
END $$;

-- Per-product reads and the admin status queue both walk newest-first.
CREATE INDEX IF NOT EXISTS idx_reviews_product_status_created
  ON catalog.reviews (product_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reviews_status_created
  ON catalog.reviews (status, created_at DESC);
