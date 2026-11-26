import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  MAX_REVIEW_LIMIT,
  type ReviewStatus,
  REVIEW_STATUSES,
} from '../reviews.types.js';

export class ListReviewsQueryDto {
  @IsOptional()
  @IsIn(REVIEW_STATUSES)
  status?: ReviewStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_REVIEW_LIMIT)
  limit?: number;
}
