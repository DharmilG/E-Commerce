import { Injectable } from '@nestjs/common';

/**
 * One counter for every failed catalog read. A well-formed response with no
 * matching row is not an outage - that is `CART_PRODUCT_UNAVAILABLE` - so the
 * counter is incremented only on the 503 path in HttpCatalogClient.fail().
 */
@Injectable()
export class CatalogMetrics {
  private unavailable = 0;

  recordUnavailable(): void {
    this.unavailable += 1;
  }

  snapshot(): { catalogUnavailable: number } {
    return { catalogUnavailable: this.unavailable };
  }
}
