import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { envValidationSchema } from './config/env.validation.js';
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
    // ntf-002 adds the Kafka consumer and ntf-003 the SQS worker. The scaffold
    // owns only the schema and health so it can be verified without a broker.
    HealthModule,
  ],
})
export class AppModule {}
