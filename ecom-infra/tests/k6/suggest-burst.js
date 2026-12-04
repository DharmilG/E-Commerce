// k6: suggestion burst, cold Redis vs warm Redis (tst-003).
//
// 9.Testing.md §7: `suggest-burst.js` compares a cold cache with a Redis hit.
// The two scenarios are separate so their p99 thresholds are independent.
// Run the cold scenario after `docker exec ecom-redis redis-cli FLUSHDB`, then
// the warm one immediately after without flushing.
//
//   BASE_URL=http://127.0.0.1 k6 run tests/k6/suggest-burst.js
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, jsonHeaders, thresholds } from './config.js';

const COLD = __ENV.SUGGEST_MODE === 'cold';

export const options = {
  scenarios: {
    burst: {
      executor: 'constant-arrival-rate',
      rate: COLD ? 5 : 100,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 5,
      maxVUs: 200,
    },
  },
  // Cold misses are allowed more headroom; the warm path must stay under 100ms.
  thresholds: thresholds(COLD ? 300 : 100),
};

export default function () {
  const response = http.get(
    `${BASE_URL}/api/search/search/suggest?q=shoe&limit=10`,
    { headers: jsonHeaders({ 'x-suggest-mode': COLD ? 'cold' : 'warm' }) },
  );
  check(response, {
    'suggest is 200': (result) => result.status === 200,
    'suggestions present': (result) => {
      try {
        const body = result.json();
        return Array.isArray(body.products) && body.products.length > 0;
      } catch { return false; }
    },
  });
}
