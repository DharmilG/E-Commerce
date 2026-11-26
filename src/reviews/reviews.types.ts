export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export const REVIEW_STATUSES: readonly ReviewStatus[] = [
  'pending',
  'approved',
  'rejected',
];

export const DEFAULT_REVIEW_LIMIT = 20;
export const MAX_REVIEW_LIMIT = 100;

export interface ReviewRow {
  id: string;
  product_id: string;
  rating: number;
  title: string | null;
  body: string;
  status: ReviewStatus;
  created_at: Date | string;
  updated_at: Date | string;
  moderated_at: Date | string | null;
}

export interface Review {
  id: string;
  productId: string;
  rating: number;
  title?: string;
  body: string;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export type CreatedReview = Pick<
  Review,
  'id' | 'productId' | 'status' | 'createdAt'
>;

export function mapReviewRow(row: ReviewRow): Review {
  return {
    id: row.id,
    productId: row.product_id,
    rating: row.rating,
    ...(row.title === null ? {} : { title: row.title }),
    body: row.body,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}
