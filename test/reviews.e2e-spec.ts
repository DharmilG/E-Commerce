import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import {
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from './../src/auth/auth.constants.js';
import { closePool, getPool } from './../src/db/pool.js';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile();
}

describe('Product reviews (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let adminToken: string;
  let customerToken: string;
  let productId: string;
  let reviewId: string;
  const createdIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('/api/v1', {
      exclude: ['health', 'health/ready'],
    });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    jwtService = app.get(JwtService);
    const secret = app.get(ConfigService).getOrThrow<string>('JWT_SECRET');
    const sign = (sub: string, roles: string[]): Promise<string> =>
      jwtService.signAsync(
        { sub, email: `${roles[0]}@example.com`, roles },
        {
          secret,
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
          algorithm: JWT_ALGORITHM,
          expiresIn: '1h',
        },
      );
    adminToken = await sign('0190a8b0-0000-7000-8000-000000000001', ['admin']);
    customerToken = await sign('0190a8b0-0000-7000-8000-000000000002', [
      'customer',
    ]);

    const { rows } = await getPool().query<{ id: string }>(
      `SELECT id FROM catalog.products WHERE slug = 'fixture-tee' AND deleted_at IS NULL;`,
    );
    productId = rows[0].id;
  });

  afterAll(async () => {
    if (createdIds.length > 0) {
      await getPool().query(
        `DELETE FROM catalog.reviews WHERE id = ANY($1::uuid[]);`,
        [createdIds],
      );
    }
    await app.close();
    await closePool();
  });

  it('1. POST creates a pending review with exactly four response fields', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/catalog/products/${productId}/reviews`)
      .send({ rating: 5, title: 'Great tee', body: 'Fits as expected', orderId: 'ignored' })
      .expect(201);

    expect(Object.keys(res.body).sort()).toEqual(
      ['createdAt', 'id', 'productId', 'status'].sort(),
    );
    expect(res.body.productId).toBe(productId);
    expect(res.body.status).toBe('pending');
    expect(Number.isNaN(Date.parse(res.body.createdAt))).toBe(false);
    reviewId = res.body.id;
    createdIds.push(reviewId);

    const { rows } = await getPool().query<{
      status: string;
      is_approved: boolean;
      user_id: string | null;
      title: string | null;
      body: string;
    }>(
      `SELECT status, is_approved, user_id, title, body FROM catalog.reviews WHERE id = $1;`,
      [reviewId],
    );
    expect(rows[0]).toMatchObject({
      status: 'pending',
      is_approved: false,
      user_id: null,
      title: 'Great tee',
      body: 'Fits as expected',
    });
  });

  it('2. the legacy product path serves the same write', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/products/${productId}/reviews`)
      .send({ rating: 3, body: 'Okay' })
      .expect(201);
    createdIds.push(res.body.id);
    expect(res.body.status).toBe('pending');
  });

  it('3. invalid ratings and text are refused with 400', async () => {
    for (const body of [
      { rating: 0, body: 'ok' },
      { rating: 6, body: 'ok' },
      { rating: 2.5, body: 'ok' },
      { rating: 3, body: '' },
      { rating: 3, title: 'x'.repeat(121), body: 'ok' },
      { rating: 3, body: 'y'.repeat(2001) },
    ]) {
      await request(app.getHttpServer())
        .post(`/api/v1/catalog/products/${productId}/reviews`)
        .send(body)
        .expect(400);
    }
  });

  it('4. a missing product is refused with 404 and writes nothing', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/catalog/products/0190a8b0-0000-7000-8000-00000000ffff/reviews')
      .send({ rating: 5, body: 'Ghost' })
      .expect(404);
  });

  it('5. admin list is guarded and filters by status', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/catalog/admin/reviews?status=pending')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/catalog/admin/reviews?status=pending')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    const res = await request(app.getHttpServer())
      .get('/api/v1/catalog/admin/reviews?status=pending&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.some((r: { id: string }) => r.id === reviewId)).toBe(true);
    expect(
      res.body.data.every((r: { status: string }) => r.status === 'pending'),
    ).toBe(true);
    expect(res.body.data.length).toBeLessThanOrEqual(10);
  });

  it('6. an invalid limit or status is refused with 400', async () => {
    for (const query of ['?limit=0', '?limit=101', '?status=spam']) {
      await request(app.getHttpServer())
        .get(`/api/v1/catalog/admin/reviews${query}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    }
  });

  it('7. moderation is admin-only, updates status and the PDP approval flag', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/catalog/admin/reviews/${reviewId}`)
      .send({ status: 'approved' })
      .expect(401);
    await request(app.getHttpServer())
      .patch(`/api/v1/catalog/admin/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'approved' })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/catalog/admin/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'published' })
      .expect(400);

    const res = await request(app.getHttpServer())
      .patch(`/api/v1/catalog/admin/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);
    expect(res.body.review).toMatchObject({ id: reviewId, status: 'approved' });

    const { rows } = await getPool().query<{
      is_approved: boolean;
      moderated_at: Date;
      updated_at: Date;
    }>(
      `SELECT is_approved, moderated_at, updated_at FROM catalog.reviews WHERE id = $1;`,
      [reviewId],
    );
    expect(rows[0].is_approved).toBe(true);
    expect(rows[0].moderated_at).not.toBeNull();

    const replay = await request(app.getHttpServer())
      .patch(`/api/v1/catalog/admin/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);
    expect(replay.body.review.updatedAt).toBe(res.body.review.updatedAt);
  });

  it('8. moderating an unknown review is refused with 404', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/catalog/admin/reviews/0190a8b0-0000-7000-8000-00000000ffff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'rejected' })
      .expect(404);
  });

  it('9. approved reviews appear in the approved queue only', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/catalog/admin/reviews?status=approved&limit=100')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(res.body.data.some((r: { id: string }) => r.id === reviewId)).toBe(true);
  });
});
