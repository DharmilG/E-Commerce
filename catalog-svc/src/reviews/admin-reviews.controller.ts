import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { ListReviewsQueryDto } from './dto/list-reviews-query.dto.js';
import { UpdateReviewStatusDto } from './dto/update-review-status.dto.js';
import { ReviewsService } from './reviews.service.js';
import { type Review } from './reviews.types.js';

@Controller('catalog/admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async listReviews(
    @Query() query: ListReviewsQueryDto,
  ): Promise<{ data: Review[] }> {
    return { data: await this.reviewsService.listReviews(query) };
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async moderateReview(
    @Param('id') id: string,
    @Body() dto: UpdateReviewStatusDto,
  ): Promise<{ review: Review }> {
    return { review: await this.reviewsService.moderateReview(id, dto) };
  }
}
