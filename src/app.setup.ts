import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';

/** Shared HTTP setup for production and e2e so behaviour cannot drift. */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('/api/v1', { exclude: ['health', 'health/ready'] });
  app.useBodyParser('json', { limit: '1mb' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.getHttpAdapter().getInstance().disable('x-powered-by');
}
