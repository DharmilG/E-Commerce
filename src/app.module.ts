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
    // imp-002 adds the upload API and SQS producer; imp-003 adds the worker and
    // the product.imported publisher. The scaffold owns schema and health only.
    HealthModule,
  ],
})
export class AppModule {}
