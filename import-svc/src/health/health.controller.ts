import { Controller, Get } from '@nestjs/common';
import { HealthService } from './health.service.js';

@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('health')
  liveness(): { status: 'ok' } {
    return this.health.checkLiveness();
  }

  @Get('health/ready')
  readiness(): Promise<{ status: 'ready'; checks: { db: 'up' } }> {
    return this.health.checkReadiness();
  }
}
