import { IsIn } from 'class-validator';
import { REVIEW_STATUSES, type ReviewStatus } from '../reviews.types.js';

export class UpdateReviewStatusDto {
  @IsIn(REVIEW_STATUSES)
  status!: ReviewStatus;
}
