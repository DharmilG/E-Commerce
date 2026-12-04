/**
 * The import schema as pure data. A unit test checks the SQL file against this
 * text so the declaration and the migration cannot drift.
 */
export const IMPORT_SCHEMA_SQL = `CREATE SCHEMA IF NOT EXISTS import;

CREATE TABLE IF NOT EXISTS import.import_jobs (
  id uuid PRIMARY KEY,
  source varchar(20) NOT NULL DEFAULT 'csv' CHECK (source IN ('csv', 'json', 'shopify', 'bigcommerce', 'odoo')),
  file_key varchar(500),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'partial')),
  total_rows integer NOT NULL DEFAULT 0,
  success_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_status ON import.import_jobs (status);
CREATE INDEX IF NOT EXISTS idx_import_jobs_created_at ON import.import_jobs (created_at);

-- One row per source row: a job is resumable and a redelivered task updates the
-- same row instead of appending another.
CREATE TABLE IF NOT EXISTS import.import_rows (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES import.import_jobs (id),
  row_number integer NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed')),
  payload jsonb NOT NULL,
  error jsonb,
  product_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS import_rows_job_row ON import.import_rows (job_id, row_number);
`;

export const IMPORT_TABLES = [
  {
    name: 'import_jobs',
    columns: [
      'id', 'source', 'file_key', 'status', 'total_rows', 'success_count',
      'failed_count', 'errors', 'created_by', 'created_at', 'updated_at',
    ],
  },
  {
    name: 'import_rows',
    columns: [
      'id', 'job_id', 'row_number', 'status', 'payload', 'error',
      'product_id', 'created_at', 'updated_at',
    ],
  },
] as const;
