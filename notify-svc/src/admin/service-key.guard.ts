import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

/** The test-email route is a support tool, not a shopper route. */
@Injectable()
export class ServiceKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.headers['x-service-key'];
    const expected = process.env.NOTIFY_INTERNAL_SERVICE_KEY;
    if (!expected || !provided || provided !== expected) {
      throw new UnauthorizedException({
        code: 'SERVICE_KEY_INVALID',
        message: provided ? 'Invalid service key' : 'Missing x-service-key header',
      });
    }
    return true;
  }
}
