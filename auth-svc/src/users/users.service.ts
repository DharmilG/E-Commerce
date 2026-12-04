import { Injectable } from '@nestjs/common';
import { getPool } from '../db/pool.js';
import { findUserById } from '../db/queries/users.sql.js';

export interface InternalUserEmail {
  userId: string;
  email: string;
}

/**
 * The only user data exposed to sibling services. The row is projected here so
 * a password hash, phone number or status can never travel through the
 * internal endpoint, even if the SELECT is widened later.
 */
@Injectable()
export class UsersService {
  async findIdEmail(userId: string): Promise<InternalUserEmail | null> {
    const client = await getPool().connect();
    try {
      const row = await findUserById(client, { id: userId });
      return row ? { userId: row.id, email: row.email } : null;
    } finally {
      client.release();
    }
  }
}
