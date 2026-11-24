import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { closePool } from '../src/db/pool.js';

describe('notify health (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app as NestExpressApplication);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await closePool();
  });

  it('answers liveness outside the API prefix', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200, { status: 'ok' });
    await request(app.getHttpServer()).get('/api/v1/health').expect(404);
  });

  it('reports readiness in the documented shape with or without Postgres', async () => {
    const response = await request(app.getHttpServer()).get('/health/ready');
    if (response.status === 200) {
      expect(response.body).toEqual({ status: 'ready', checks: { db: 'up' } });
    } else {
      expect(response.status).toBe(503);
      expect(response.body).toEqual({ status: 'not_ready', checks: { db: 'down' } });
    }
  });
});
