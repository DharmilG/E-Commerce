import { NotFoundException } from '@nestjs/common';
import { ProductsRepository } from '../products/products.repository.js';
import { ReviewsRepository } from './reviews.repository.js';
import { ReviewsService } from './reviews.service.js';
import { type Review } from './reviews.types.js';

describe('ReviewsService', () => {
  let service: ReviewsService;
  let repository: {
    create: ReturnType<typeof vi.fn>;
    findAll: ReturnType<typeof vi.fn>;
    updateStatus: ReturnType<typeof vi.fn>;
  };
  let productsRepository: { findById: ReturnType<typeof vi.fn> };

  const created = {
    id: '0190a8b0-0000-7000-8000-0000000000a1',
    productId: '0190a8b0-0000-7000-8000-000000000001',
    status: 'pending' as const,
    createdAt: '2026-11-26T00:00:00.000Z',
  };
  const review: Review = {
    ...created,
    rating: 5,
    body: 'Great fit',
    updatedAt: '2026-11-26T00:00:00.000Z',
  };

  beforeEach(() => {
    repository = {
      create: vi.fn(),
      findAll: vi.fn(),
      updateStatus: vi.fn(),
    };
    productsRepository = { findById: vi.fn() };
    service = new ReviewsService(
      repository as unknown as ReviewsRepository,
      productsRepository as unknown as ProductsRepository,
    );
  });

  it('creates a pending review only after the product exists', async () => {
    productsRepository.findById.mockResolvedValue({ id: created.productId });
    repository.create.mockResolvedValue(created);

    const result = await service.createReview(created.productId, {
      rating: 5,
      body: 'Great fit',
    });

    expect(productsRepository.findById).toHaveBeenCalledWith(created.productId);
    expect(repository.create).toHaveBeenCalledWith(created.productId, {
      rating: 5,
      body: 'Great fit',
    });
    expect(result).toEqual({
      id: created.id,
      productId: created.productId,
      status: 'pending',
      createdAt: created.createdAt,
    });
  });

  it('refuses a review for a missing product without writing a row', async () => {
    productsRepository.findById.mockResolvedValue(null);

    await expect(
      service.createReview('missing', { rating: 4, body: 'Nice' }),
    ).rejects.toThrow(NotFoundException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('applies the default page size and passes an explicit status filter', async () => {
    repository.findAll.mockResolvedValue([review]);

    expect(await service.listReviews({})).toEqual([review]);
    expect(repository.findAll).toHaveBeenCalledWith({ limit: 20, status: undefined });

    await service.listReviews({ status: 'approved', limit: 5 });
    expect(repository.findAll).toHaveBeenCalledWith({ limit: 5, status: 'approved' });
  });

  it('returns the moderated review', async () => {
    const approved: Review = { ...review, status: 'approved' };
    repository.updateStatus.mockResolvedValue(approved);

    expect(await service.moderateReview(review.id, { status: 'approved' })).toEqual(
      approved,
    );
    expect(repository.updateStatus).toHaveBeenCalledWith(review.id, 'approved');
  });

  it('refuses to moderate a review that does not exist', async () => {
    repository.updateStatus.mockResolvedValue(null);

    await expect(
      service.moderateReview('missing', { status: 'rejected' }),
    ).rejects.toThrow(NotFoundException);
  });
});
