import { AdminReviewsController } from './admin-reviews.controller.js';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';
import { type Review } from './reviews.types.js';

describe('ReviewsController', () => {
  it('returns the four-field created envelope', async () => {
    const created = {
      id: '0190a8b0-0000-7000-8000-0000000000a1',
      productId: '0190a8b0-0000-7000-8000-000000000001',
      status: 'pending' as const,
      createdAt: '2026-11-26T00:00:00.000Z',
    };
    const service = { createReview: vi.fn().mockResolvedValue(created) };
    const controller = new ReviewsController(service as unknown as ReviewsService);
    const dto = { rating: 5, body: 'Great fit' };

    expect(await controller.createReview(created.productId, dto)).toEqual(created);
    expect(service.createReview).toHaveBeenCalledWith(created.productId, dto);
  });
});

describe('AdminReviewsController', () => {
  const review: Review = {
    id: '0190a8b0-0000-7000-8000-0000000000a1',
    productId: '0190a8b0-0000-7000-8000-000000000001',
    rating: 4,
    body: 'Nice',
    status: 'pending',
    createdAt: '2026-11-26T00:00:00.000Z',
    updatedAt: '2026-11-26T00:00:00.000Z',
  };

  it('wraps the moderation list in data', async () => {
    const service = { listReviews: vi.fn().mockResolvedValue([review]) };
    const controller = new AdminReviewsController(
      service as unknown as ReviewsService,
    );

    expect(await controller.listReviews({ status: 'pending' })).toEqual({
      data: [review],
    });
    expect(service.listReviews).toHaveBeenCalledWith({ status: 'pending' });
  });

  it('wraps the moderation result in review', async () => {
    const approved: Review = { ...review, status: 'approved' };
    const service = { moderateReview: vi.fn().mockResolvedValue(approved) };
    const controller = new AdminReviewsController(
      service as unknown as ReviewsService,
    );

    expect(await controller.moderateReview(review.id, { status: 'approved' })).toEqual(
      { review: approved },
    );
    expect(service.moderateReview).toHaveBeenCalledWith(review.id, {
      status: 'approved',
    });
  });
});
