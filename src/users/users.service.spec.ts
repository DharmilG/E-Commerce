import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/pool.js', () => ({ getPool: vi.fn() }));
vi.mock('../db/queries/users.sql.js', () => ({ findUserById: vi.fn() }));

import { getPool } from '../db/pool.js';
import { findUserById } from '../db/queries/users.sql.js';
import { UsersService } from './users.service.js';

describe('UsersService (internal email lookup)', () => {
  const service = new UsersService();
  const release = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPool).mockReturnValue({ connect: vi.fn(async () => ({ release })) } as never);
  });

  it('projects only the id and email', async () => {
    vi.mocked(findUserById).mockResolvedValueOnce({
      id: 'u-1',
      email: 'a@example.com',
      password_hash: 'secret-hash',
      first_name: 'Ada',
      last_name: 'Lovelace',
      status: 'active',
    } as never);

    expect(await service.findIdEmail('u-1')).toEqual({
      userId: 'u-1',
      email: 'a@example.com',
    });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('returns null for an unknown user', async () => {
    vi.mocked(findUserById).mockResolvedValueOnce(null);
    expect(await service.findIdEmail('missing')).toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('releases the client when the query throws', async () => {
    vi.mocked(findUserById).mockRejectedValueOnce(new Error('db down'));
    await expect(service.findIdEmail('u-1')).rejects.toThrow('db down');
    expect(release).toHaveBeenCalledTimes(1);
  });
});
