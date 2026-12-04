import { randomUUID } from 'node:crypto';
import { PoolClient } from 'pg';
import { closePool, getPool } from '../src/db/pool.js';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile();
}

// The role created by db/005-cart-settings-audit-role.sql. Assuming it on an
// ordinary pooled connection exercises its grants without needing a second
// login or a stored password.
const AUDIT_ROLE = 'cart_app';
const DENIED = /permission denied for table settings_audit/;

describe('Cart settings audit role (e2e)', () => {
  let client: PoolClient;

  beforeAll(async () => {
    client = await getPool().connect();
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE ${AUDIT_ROLE}`);
  });

  afterAll(async () => {
    if (client) {
      await client.query('ROLLBACK');
      client.release();
    }
    await closePool();
  });

  it('appends and reads an audit row as the restricted role', async () => {
    const requestId = `audit-role-e2e-${randomUUID()}`;

    await client.query(
      `INSERT INTO cart.settings_audit
         (scope, version, old_values, new_values, changed_by, request_id)
       VALUES ('global', 1, NULL, '{}'::jsonb, NULL, $1)`,
      [requestId],
    );

    const { rows } = await client.query<{ request_id: string }>(
      `SELECT request_id FROM cart.settings_audit WHERE request_id = $1`,
      [requestId],
    );
    expect(rows.map((r) => r.request_id)).toEqual([requestId]);
  });

  it('rejects UPDATE on the audit table', async () => {
    await expectDenied(
      `UPDATE cart.settings_audit SET version = version + 1 WHERE scope = 'global'`,
    );
  });

  it('rejects DELETE on the audit table', async () => {
    await expectDenied(
      `DELETE FROM cart.settings_audit WHERE scope = 'global'`,
    );
  });

  // A permission error aborts the surrounding transaction. A savepoint keeps
  // the rejection isolated so the remaining assertions still run.
  async function expectDenied(sql: string): Promise<void> {
    await client.query('SAVEPOINT audit_role_denied');
    try {
      await expect(client.query(sql)).rejects.toThrow(DENIED);
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT audit_role_denied');
      await client.query('RELEASE SAVEPOINT audit_role_denied');
    }
  }
});
