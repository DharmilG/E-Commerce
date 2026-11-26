import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { ReviewsService } from './reviews.service.js';
import { type CreatedReview } from './reviews.types.js';

@Controller(['catalog/products/:id/reviews', 'products/:id/reviews'])
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createReview(
    @Param('id') productId: string,
    @Body() dto: CreateReviewDto,
  ): Promise<CreatedReview> {
    return this.reviewsService.createReview(productId, dto);
  }
}
