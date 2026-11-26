import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateReviewDto } from './create-review.dto.js';
import { ListReviewsQueryDto } from './list-reviews-query.dto.js';
import { UpdateReviewStatusDto } from './update-review-status.dto.js';

describe('review DTOs', () => {
  it('accepts rating 1-5, optional title up to 120 and body up to 2000', async () => {
    const dto = plainToInstance(CreateReviewDto, {
      rating: 5,
      title: 'x'.repeat(120),
      body: 'y'.repeat(2000),
    });
    expect(await validate(dto)).toEqual([]);
  });

  it.each([
    [{ rating: 0, body: 'ok' }],
    [{ rating: 6, body: 'ok' }],
    [{ rating: 2.5, body: 'ok' }],
    [{ rating: 3, title: 'x'.repeat(121), body: 'ok' }],
    [{ rating: 3, body: '' }],
    [{ rating: 3, body: 'y'.repeat(2001) }],
  ])('rejects an invalid create body %j', async (raw) => {
    const dto = plainToInstance(CreateReviewDto, raw);
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('lets the global whitelist drop undeclared fields such as orderId', async () => {
    const dto = plainToInstance(CreateReviewDto, {
      rating: 4,
      body: 'ok',
      orderId: 'order-1',
    });
    expect(await validate(dto, { whitelist: true })).toEqual([]);
    expect(dto).not.toHaveProperty('orderId');
  });

  it('turns query strings into numbers and bounds the page size', async () => {
    const ok = plainToInstance(ListReviewsQueryDto, {
      status: 'approved',
      limit: '25',
    });
    expect(await validate(ok)).toEqual([]);
    expect(ok.limit).toBe(25);

    for (const limit of ['0', '101', 'abc']) {
      const bad = plainToInstance(ListReviewsQueryDto, { limit });
      expect((await validate(bad)).length).toBeGreaterThan(0);
    }

    const badStatus = plainToInstance(ListReviewsQueryDto, { status: 'spam' });
    expect((await validate(badStatus)).length).toBeGreaterThan(0);
  });

  it('only accepts the three moderation statuses', async () => {
    for (const status of ['pending', 'approved', 'rejected']) {
      expect(
        await validate(plainToInstance(UpdateReviewStatusDto, { status })),
      ).toEqual([]);
    }
    expect(
      (
        await validate(
          plainToInstance(UpdateReviewStatusDto, { status: 'published' }),
        )
      ).length,
    ).toBeGreaterThan(0);
  });
});
