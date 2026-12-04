import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { getPool } from '../db/pool.js';
import { HealthService } from './health.service.js';

vi.mock('../db/pool.js', () => ({ getPool: vi.fn() }));

const mockedGetPool = vi.mocked(getPool);

describe('HealthService', () => {
  const service = new HealthService();
  const query = vi.fn();

  it('answers liveness without touching the database', () => {
    expect(service.checkLiveness()).toEqual({ status: 'ok' });
    expect(mockedGetPool).not.toHaveBeenCalled();
  });

  it('reports ready when SELECT 1 answers', async () => {
    mockedGetPool.mockReturnValue({ query } as unknown as Pool);
    query.mockResolvedValueOnce({ rows: [] });

    await expect(service.checkReadiness()).resolves.toEqual({
      status: 'ready',
      checks: { db: 'up' },
    });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('throws the verbatim not_ready body and hides the driver error', async () => {
    mockedGetPool.mockReturnValue({ query } as unknown as Pool);
    query.mockRejectedValueOnce(new Error('password authentication failed'));
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    const error = await service.checkReadiness().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getStatus()).toBe(503);
    expect((error as ServiceUnavailableException).getResponse()).toEqual({
      status: 'not_ready',
      checks: { db: 'down' },
    });
    expect(JSON.stringify((error as ServiceUnavailableException).getResponse())).not.toContain(
      'password',
    );
    vi.restoreAllMocks();
  });
});
