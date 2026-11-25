import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { envValidationSchema } from './config/env.validation.js';
import { AdminModule } from './admin/admin.module.js';
import { EventsModule } from './consumer/events.module.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
      validationOptions: {
        libraryOptions: { abortEarly: false, allowUnknown: true },
      },
    }),
    // ntf-002 adds the Kafka consumer and producer-only SQS module. ntf-003
    // will add the worker that actually sends email.
    HealthModule,
    EventsModule,
    AdminModule,
  ],
})
export class AppModule {}
