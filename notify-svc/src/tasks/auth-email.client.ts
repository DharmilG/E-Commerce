import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * The only way from a user id to an address. The key is mandatory here even
 * though the env schema leaves it optional for the scaffold: a worker without
 * a key must fail loudly rather than send unauthenticated lookups.
 */
@Injectable()
export class AuthEmailClient {
  constructor(private readonly config: ConfigService) {}

  async lookup(userId: string): Promise<string | null> {
    const key = this.config.get<string>('NOTIFY_INTERNAL_SERVICE_KEY');
    if (!key) throw new Error('NOTIFY_INTERNAL_SERVICE_KEY is required to resolve addresses');

    const base = this.config.get<string>('AUTH_SVC_URL', 'http://localhost:4010');
    const response = await fetch(
      `${base}/api/v1/internal/users/${encodeURIComponent(userId)}/email`,
      {
        headers: { 'x-service-key': key },
        signal: AbortSignal.timeout(2000),
      },
    );
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`auth email lookup failed with status ${response.status}`);
    }
    const body = (await response.json()) as { email?: string };
    if (!body.email) throw new Error('auth email lookup returned no address');
    return body.email;
  }
}
