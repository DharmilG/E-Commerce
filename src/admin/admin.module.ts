import { Module } from '@nestjs/common';
import { EventsModule } from '../consumer/events.module.js';
import { AdminController } from './admin.controller.js';
import { ServiceKeyGuard } from './service-key.guard.js';

@Module({
  imports: [EventsModule],
  controllers: [AdminController],
  providers: [ServiceKeyGuard],
})
export class AdminModule {}
