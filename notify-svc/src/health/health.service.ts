import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { getPool } from '../db/pool.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  /** Liveness touches no dependency: a DB outage must not trigger a restart loop. */
  checkLiveness(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** Readiness: the shared Postgres instance is the only wired dependency. */
  async checkReadiness(): Promise<{ status: 'ready'; checks: { db: 'up' } }> {
    try {
      await getPool().query('SELECT 1');
      return { status: 'ready', checks: { db: 'up' } };
    } catch (error) {
      this.logger.error(
        'Database connection failed',
        error instanceof Error ? error.stack ?? error.message : String(error),
      );
      // An object is used verbatim as the response body; a string would become
      // Nest's default { statusCode, message, error } shape instead.
      throw new ServiceUnavailableException({
        status: 'not_ready',
        checks: { db: 'down' },
      });
    }
  }
}
