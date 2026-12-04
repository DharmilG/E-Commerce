BEGIN;

-- One-time password-reset links. Only the SHA-256 fingerprint of a link is
-- stored: the raw value exists only in the emailed URL, never in a database
-- column, a log line, or an event payload.
CREATE TABLE IF NOT EXISTS auth.password_reset_tokens (
  id uuid DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  token_hash varchar(255) NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id),
  CONSTRAINT password_reset_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT password_reset_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id ON auth.password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at ON auth.password_reset_tokens (expires_at);

COMMIT;
