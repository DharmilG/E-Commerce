import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';

/**
 * Guard for the internal email lookup. The key comes from
 * INTERNAL_SERVICE_KEY, which the env schema makes mandatory, so there is no
 * development fallback that could reach a deployed service.
 */
@Injectable()
export class ServiceKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.headers['x-service-key'];
    const expected = process.env.INTERNAL_SERVICE_KEY;

    if (!provided || provided !== expected) {
      throw new UnauthorizedException({
        code: 'SERVICE_KEY_INVALID',
        message: provided ? 'Invalid service key' : 'Missing x-service-key header',
      });
    }

    return true;
  }
}
