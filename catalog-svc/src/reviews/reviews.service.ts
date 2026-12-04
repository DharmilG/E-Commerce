import { Injectable, NotFoundException } from '@nestjs/common';
import { ProductsRepository } from '../products/products.repository.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { ListReviewsQueryDto } from './dto/list-reviews-query.dto.js';
import { UpdateReviewStatusDto } from './dto/update-review-status.dto.js';
import { ReviewsRepository } from './reviews.repository.js';
import {
  type CreatedReview,
  DEFAULT_REVIEW_LIMIT,
  type Review,
} from './reviews.types.js';

@Injectable()
export class ReviewsService {
  constructor(
    private readonly reviewsRepository: ReviewsRepository,
    private readonly productsRepository: ProductsRepository,
  ) {}

  async createReview(
    productId: string,
    dto: CreateReviewDto,
  ): Promise<CreatedReview> {
    const product = await this.productsRepository.findById(productId);
    if (!product) {
      throw new NotFoundException(`Product with ID '${productId}' not found`);
    }
    return this.reviewsRepository.create(productId, dto);
  }

  async listReviews(query: ListReviewsQueryDto): Promise<Review[]> {
    return this.reviewsRepository.findAll({
      status: query.status,
      limit: query.limit ?? DEFAULT_REVIEW_LIMIT,
    });
  }

  async moderateReview(
    id: string,
    dto: UpdateReviewStatusDto,
  ): Promise<Review> {
    const review = await this.reviewsRepository.updateStatus(id, dto.status);
    if (!review) {
      throw new NotFoundException(`Review with ID '${id}' not found`);
    }
    return review;
  }
}
