import { Controller, Get, Header, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { ServiceKeyGuard } from '../auth/guards/service-key.guard.js';
import { InternalUserEmail, UsersService } from './users.service.js';

/**
 * The address resolver notify-svc needs. user.registered deliberately carries
 * no PII, so this is the only path from a user id to an address, and it is
 * reachable only with the service key.
 */
@Controller(['auth/internal', 'internal'])
@UseGuards(ServiceKeyGuard)
export class InternalController {
  constructor(private readonly users: UsersService) {}

  @Get('users/:id/email')
  @Header('Cache-Control', 'no-store')
  async getEmail(@Param('id') id: string): Promise<InternalUserEmail> {
    const found = await this.users.findIdEmail(id);
    if (!found) throw new NotFoundException('User not found');
    return found;
  }
}
