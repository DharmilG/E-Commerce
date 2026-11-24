CREATE SCHEMA IF NOT EXISTS notify;

CREATE TABLE IF NOT EXISTS notify.email_logs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  to_address text NOT NULL,
  subject text NOT NULL,
  template text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS email_logs_status_idx ON notify.email_logs (status);
CREATE INDEX IF NOT EXISTS email_logs_user_idx ON notify.email_logs (user_id, created_at DESC);

-- The claim shares a transaction with the email_logs write, so at-least-once
-- delivery cannot send the same message twice.
CREATE TABLE IF NOT EXISTS notify.processed_events (
  event_id uuid PRIMARY KEY,
  topic text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);
