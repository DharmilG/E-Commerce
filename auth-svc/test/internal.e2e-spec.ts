import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { closePool, getPool } from '../src/db/pool.js';

const SERVICE_KEY = process.env.INTERNAL_SERVICE_KEY as string;

describe('Internal email lookup (e2e)', () => {
  let app: INestApplication;
  let userId: string;
  let email: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    email = `internal-${randomUUID()}@example.com`;
    const registered = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'securePassword123', firstName: 'Ada', lastName: 'Lovelace' })
      .expect(201);
    userId = registered.body.user.id;
  });

  afterAll(async () => {
    await app.close();
    if (userId) {
      await getPool().query(
        'DELETE FROM auth.outbox WHERE aggregate_id = $1::uuid',
        [userId],
      );
    }
    await closePool();
  });

  it('returns only the user id and email', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/internal/users/${userId}/email`)
      .set('x-service-key', SERVICE_KEY)
      .expect(200);

    expect(response.body).toEqual({ userId, email: email.toLowerCase() });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('serves the same lookup on the service-prefixed path', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/auth/internal/users/${userId}/email`)
      .set('x-service-key', SERVICE_KEY)
      .expect(200, { userId, email: email.toLowerCase() });
  });

  it('rejects a missing or wrong service key with the shared envelope', async () => {
    const missing = await request(app.getHttpServer())
      .get(`/api/v1/internal/users/${userId}/email`)
      .expect(401);
    expect(missing.body.error).toEqual(
      expect.objectContaining({ code: 'SERVICE_KEY_INVALID' }),
    );
    expect(missing.body).toEqual(
      expect.objectContaining({ requestId: expect.any(String), timestamp: expect.any(String) }),
    );

    const wrong = await request(app.getHttpServer())
      .get(`/api/v1/internal/users/${userId}/email`)
      .set('x-service-key', 'guess')
      .expect(401);
    expect(wrong.body.error.code).toBe('SERVICE_KEY_INVALID');
  });

  it('returns 404 in the shared envelope for an unknown user', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/internal/users/${randomUUID()}/email`)
      .set('x-service-key', SERVICE_KEY)
      .expect(404);
    expect(response.body.error).toEqual(
      expect.objectContaining({ code: expect.any(String) }),
    );
    expect(response.body.requestId).toEqual(expect.any(String));
  });

  it('never exposes password or token fields and writes no outbox row', async () => {
    const before = await getPool().query(
      'SELECT count(*)::int AS n FROM auth.outbox WHERE aggregate_id = $1::uuid',
      [userId],
    );
    const response = await request(app.getHttpServer())
      .get(`/api/v1/internal/users/${userId}/email`)
      .set('x-service-key', SERVICE_KEY)
      .expect(200);

    expect(Object.keys(response.body).sort()).toEqual(['email', 'userId']);
    const after = await getPool().query(
      'SELECT count(*)::int AS n FROM auth.outbox WHERE aggregate_id = $1::uuid',
      [userId],
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });
});
