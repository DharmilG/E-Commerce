import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';
import { getPool } from '../db/pool.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import {
  type CreatedReview,
  mapReviewRow,
  type Review,
  type ReviewRow,
  type ReviewStatus,
} from './reviews.types.js';

const REVIEW_COLUMNS = `id, product_id, rating, title, body, status, created_at, updated_at, moderated_at`;

@Injectable()
export class ReviewsRepository {
  async create(
    productId: string,
    dto: CreateReviewDto,
  ): Promise<CreatedReview> {
    const id = uuidv7();
    const { rows } = await getPool().query<ReviewRow>(
      `INSERT INTO catalog.reviews (id, product_id, rating, title, body, status, is_approved)
       VALUES ($1, $2, $3, $4, $5, 'pending', false)
       RETURNING ${REVIEW_COLUMNS};`,
      [id, productId, dto.rating, dto.title ?? null, dto.body],
    );

    const created = mapReviewRow(rows[0]);
    return {
      id: created.id,
      productId: created.productId,
      status: 'pending',
      createdAt: created.createdAt,
    };
  }

  async findAll(options: {
    status?: ReviewStatus;
    limit: number;
  }): Promise<Review[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (options.status !== undefined) {
      conditions.push(`status = $${values.length + 1}`);
      values.push(options.status);
    }
    values.push(options.limit);

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await getPool().query<ReviewRow>(
      `SELECT ${REVIEW_COLUMNS}
       FROM catalog.reviews
       ${where}
       ORDER BY created_at DESC, id DESC
       LIMIT $${values.length};`,
      values,
    );

    return rows.map(mapReviewRow);
  }

  async updateStatus(id: string, status: ReviewStatus): Promise<Review | null> {
    // `is_approved` is the flag the PDP rating reads; keep it derived from
    // status. A replay of the same decision leaves the audit timestamps alone.
    const { rows } = await getPool().query<ReviewRow>(
      `UPDATE catalog.reviews
       SET status = $2::text,
           is_approved = ($2::text = 'approved'),
           moderated_at = CASE WHEN status = $2::text THEN moderated_at ELSE now() END,
           updated_at = CASE WHEN status = $2::text THEN updated_at ELSE now() END
       WHERE id = $1
       RETURNING ${REVIEW_COLUMNS};`,
      [id, status],
    );

    return rows[0] ? mapReviewRow(rows[0]) : null;
  }
}
