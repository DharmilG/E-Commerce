import { UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { AuthOutbox } from '../outbox/auth-outbox.js';
import { getPool } from '../db/pool.js';
import type { PasswordResetTokenRow, UserRow } from '../db/rows.js';

vi.mock('../db/pool.js', () => ({
  getPool: vi.fn(),
  closePool: vi.fn(),
}));

const GENERIC_BODY = {
  message: 'If an account exists for that email, a password reset link has been sent.',
};

const ACTIVE_USER: UserRow = {
  id: '11111111-1111-4111-8111-111111111111',
  password_hash: 'argon2$existing',
  first_name: 'Ana',
  last_name: 'Example',
  email: 'ana@example.com',
  phone: null,
  avatar_url: null,
  status: 'active',
  last_login_at: null,
  created_at: new Date('2026-01-01T00:00:00Z'),
  updated_at: new Date('2026-01-01T00:00:00Z'),
};

const TOKEN_ROW: PasswordResetTokenRow = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: ACTIVE_USER.id,
  token_hash: 'a'.repeat(64),
  expires_at: new Date(Date.now() + 15 * 60 * 1000),
  consumed_at: null,
  created_at: new Date(),
};

interface ClientOptions {
  /** null = no such user; undefined = the active fixture user. */
  user?: UserRow | null;
  /** Row returned by the guarded consume UPDATE; null = link not usable. */
  consumeRow?: PasswordResetTokenRow | null;
  /** Row found afterwards, used only to classify the failure. */
  staleRow?: PasswordResetTokenRow | null;
}

function makeClient(options: ClientOptions = {}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      queries.push({ sql: normalized, params });

      if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') {
        return { rows: [] };
      }
      if (normalized.includes('WHERE email = $1') && normalized.includes('FROM auth.users')) {
        return { rows: options.user === undefined ? [ACTIVE_USER] : options.user ? [options.user] : [] };
      }
      if (normalized.includes('UPDATE auth.password_reset_tokens')) {
        return { rows: options.consumeRow ? [options.consumeRow] : [] };
      }
      if (normalized.includes('FROM auth.password_reset_tokens') && normalized.includes('WHERE token_hash = $1')) {
        return { rows: options.staleRow ? [options.staleRow] : [] };
      }
      if (normalized.includes('INSERT INTO auth.password_reset_tokens')) {
        return { rows: [TOKEN_ROW] };
      }
      if (normalized.includes('UPDATE auth.users')) {
        return { rows: [] };
      }
      if (normalized.includes('UPDATE auth.refresh_tokens')) {
        return { rows: [] };
      }
      if (normalized.includes('FROM auth.users') && normalized.includes('WHERE id = $1')) {
        return { rows: options.user === undefined ? [ACTIVE_USER] : options.user ? [options.user] : [] };
      }
      throw new Error(`Unexpected SQL: ${normalized}`);
    }),
    release: vi.fn(),
  };
  return { client, queries };
}

describe('AuthService password reset', () => {
  let service: AuthService;
  let outbox: { recordUserRegistered: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: JwtService, useValue: { signAsync: vi.fn() } },
        { provide: AuthOutbox, useValue: { recordUserRegistered: vi.fn() } },
      ],
    }).compile();
    service = module.get<AuthService>(AuthService);
    outbox = module.get(AuthOutbox);
    vi.mocked(getPool).mockReset();
  });

  function install(client: ReturnType<typeof makeClient>['client']): void {
    vi.mocked(getPool).mockReturnValue({
      connect: vi.fn(async () => client),
    } as never);
  }

  it('stores only a fingerprint of the one-time token and never emits an event', async () => {
    const { client, queries } = makeClient();
    install(client);

    expect(await service.forgotPassword({ email: 'ana@example.com' })).toEqual(GENERIC_BODY);

    const insert = queries.find((q) => q.sql.includes('INSERT INTO auth.password_reset_tokens'));
    expect(insert).toBeDefined();
    const fingerprint = insert!.params[2] as string;
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    // The raw 64-hex secret is never written anywhere; the only 64-hex value
    // that reaches a query is its SHA-256 fingerprint.
    expect(
      queries.filter((q) => q.params.some((p) => typeof p === 'string' && /^[0-9a-f]{64}$/.test(p))),
    ).toHaveLength(1);
    expect(outbox.recordUserRegistered).not.toHaveBeenCalled();
    expect(JSON.stringify(GENERIC_BODY)).not.toContain('ana@example.com');
  });

  it('returns the identical body for an unknown email and a disabled account', async () => {
    const missing = makeClient({ user: null });
    install(missing.client);
    const missingBody = await service.forgotPassword({ email: 'nobody@example.com' });

    const disabled = makeClient({ user: { ...ACTIVE_USER, status: 'disabled' } });
    install(disabled.client);
    const disabledBody = await service.forgotPassword({ email: 'disabled@example.com' });

    expect(missingBody).toEqual(GENERIC_BODY);
    expect(disabledBody).toEqual(GENERIC_BODY);
    expect(missing.queries.some((q) => q.sql.includes('INSERT INTO auth.password_reset_tokens'))).toBe(false);
    expect(disabled.queries.some((q) => q.sql.includes('INSERT INTO auth.password_reset_tokens'))).toBe(false);
  });

  it('invalidates earlier links before issuing a new one', async () => {
    const { client, queries } = makeClient();
    install(client);
    await service.forgotPassword({ email: 'ana@example.com' });

    const revokeIndex = queries.findIndex((q) => q.sql.includes('UPDATE auth.password_reset_tokens'));
    const insertIndex = queries.findIndex((q) => q.sql.includes('INSERT INTO auth.password_reset_tokens'));
    expect(revokeIndex).toBeGreaterThanOrEqual(0);
    expect(insertIndex).toBeGreaterThan(revokeIndex);
  });

  it('consumes a valid link, replaces the password and revokes every session', async () => {
    const { client, queries } = makeClient({ consumeRow: TOKEN_ROW });
    install(client);

    await expect(
      service.resetPassword({ token: 'raw-secret-token', newPassword: 'NewPassword123' }),
    ).resolves.toBeUndefined();

    const consume = queries.find((q) => q.sql.includes('UPDATE auth.password_reset_tokens'));
    expect(consume?.sql).toContain('consumed_at IS NULL');
    expect(consume?.sql).toContain('expires_at > now()');
    expect(consume?.params[0]).toBe(
      createHash('sha256').update('raw-secret-token').digest('hex'),
    );
    expect(queries.some((q) => q.sql.includes('UPDATE auth.users'))).toBe(true);
    expect(queries.some((q) => q.sql.includes('UPDATE auth.refresh_tokens'))).toBe(true);
    expect(queries.some((q) => q.sql === 'COMMIT')).toBe(true);
    expect(queries.some((q) => q.params.includes('raw-secret-token'))).toBe(false);
  });

  it('rejects an unknown link with RESET_TOKEN_INVALID', async () => {
    const { client } = makeClient({ consumeRow: null, staleRow: null });
    install(client);

    await expect(
      service.resetPassword({ token: 'unknown', newPassword: 'NewPassword123' }),
    ).rejects.toMatchObject({ response: { code: 'RESET_TOKEN_INVALID' } });
  });

  it('rejects an already-consumed link even when it has not expired', async () => {
    const { client } = makeClient({ consumeRow: null, staleRow: TOKEN_ROW });
    install(client);

    await expect(
      service.resetPassword({ token: 'used', newPassword: 'NewPassword123' }),
    ).rejects.toMatchObject({ response: { code: 'RESET_TOKEN_INVALID' } });
  });

  it('rejects an expired link with RESET_TOKEN_EXPIRED', async () => {
    const expired = { ...TOKEN_ROW, expires_at: new Date(Date.now() - 1000) };
    const { client } = makeClient({ consumeRow: null, staleRow: expired });
    install(client);

    await expect(
      service.resetPassword({ token: 'expired', newPassword: 'NewPassword123' }),
    ).rejects.toMatchObject({ response: { code: 'RESET_TOKEN_EXPIRED' } });
  });

  it('rolls back and changes nothing when the account was disabled after the link was sent', async () => {
    const { client, queries } = makeClient({
      consumeRow: TOKEN_ROW,
      user: { ...ACTIVE_USER, status: 'disabled' },
    });
    install(client);

    await expect(
      service.resetPassword({ token: 'valid', newPassword: 'NewPassword123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(queries.some((q) => q.sql === 'ROLLBACK')).toBe(true);
    expect(queries.some((q) => q.sql.includes('UPDATE auth.users'))).toBe(false);
  });
});
