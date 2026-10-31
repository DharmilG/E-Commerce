import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp, configureEventConsumer } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  configureApp(app);
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);
  const port = Number(configService.getOrThrow<string>('PORT'));

  await app.listen(port, '0.0.0.0');

  // Deliberately not awaited. The HTTP API answers as soon as it is listening,
  // and a broker that is down only delays the consumer: `configureEventConsumer`
  // retries every five seconds and never rejects, so the index catches up
  // instead of the process refusing to start.
  void configureEventConsumer(app, configService);
}

await bootstrap();
