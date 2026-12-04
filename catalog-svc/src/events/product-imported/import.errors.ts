// ADR-events: closed DLQ reasons, deterministic fails (see Documentation/ARCHITECTURE_DECISIONS.md)
export type ProductImportReason =
  | 'unresolved-reference'
  | 'sku-conflict'
  | 'slug-conflict'
  | 'variant-sku-conflict';

// ADR-events: closed DLQ reasons, deterministic fails (see Documentation/ARCHITECTURE_DECISIONS.md)
export class ProductImportRejectedError extends Error {
  constructor(
    readonly reason: ProductImportReason,
    message: string,
  ) {
    super(message);
    this.name = 'ProductImportRejectedError';
  }
}
