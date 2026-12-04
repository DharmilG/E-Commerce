// k6: product detail page with 400 variants (tst-003).
//
// 9.Testing.md §2/§7: P99 < 200ms for a PDP with 400 variants. The page is
// assembled from the catalog HTTP seam, so the load test calls that seam.
//
//   BASE_URL=http://127.0.0.1 PRODUCT_ID=<uuid-of-400-variant-fixture> \
//     k6 run tests/k6/pdp-400-variants.js
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, jsonHeaders, requireEnv, thresholds } from './config.js';

const PRODUCT_ID = requireEnv('PRODUCT_ID');

export const options = {
  scenarios: {
    reads: {
      executor: 'constant-arrival-rate',
      rate: 50,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 10,
      maxVUs: 100,
    },
  },
  thresholds: thresholds(200),
};

export default function () {
  const response = http.get(
    `${BASE_URL}/api/catalog/catalog/products/id/${PRODUCT_ID}?with=variants,options,images`,
    { headers: jsonHeaders() },
  );
  check(response, {
    'PDP is 200': (result) => result.status === 200,
    '400 variants returned': (result) => {
      try { return (result.json('product.variants') ?? []).length === 400; } catch { return false; }
    },
  });
}
