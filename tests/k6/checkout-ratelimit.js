// k6: checkout rate limit, sustained load must start returning 429 (tst-003).
//
// 9.Testing.md §7: `checkout-ratelimit.js` (5/s -> 429). Each VU sends a
// checkout with a unique idempotency key so the limiter, not dedupe, is measured.
// The threshold is on an aggregate counter, not on a single request, because a
// 200 response is the correct answer for the requests under the limit.
//
//   BASE_URL=<edge> PRODUCT_ID=<uuid> TOKEN=<bearer> \
//     k6 run tests/k6/checkout-ratelimit.js
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL, jsonHeaders, requireEnv } from './config.js';

const PRODUCT_ID = requireEnv('PRODUCT_ID');
const TOKEN = requireEnv('TOKEN');
const rateLimited = new Counter('rate_limited');

export const options = {
  scenarios: {
    limiter: {
      executor: 'constant-arrival-rate',
      rate: 20,
      timeUnit: '1s',
      duration: '30s',
      preAllocatedVUs: 5,
      maxVUs: 50,
    },
  },
  thresholds: {
    checks: ['rate==1'],
    rate_limited: ['count>0'],
  },
};

export default function () {
  const address = {
    line1: '1 Load Test Street', city: 'San Francisco', state: 'CA',
    postalCode: '94103', country: 'US',
  };
  const response = http.post(
    `${BASE_URL}/api/order/checkout`,
    JSON.stringify({
      items: [{ productId: PRODUCT_ID, qty: 1 }],
      shippingAddress: address,
      billingAddress: address,
      payment: { provider: 'mock' },
    }),
    { headers: jsonHeaders({
      Authorization: `Bearer ${TOKEN}`,
      'x-idempotency-key': `k6-${__VU}-${__ITER}`,
    }) },
  );
  if (response.status === 429) rateLimited.add(1);
  check(response, {
    'accepted or rate-limited': (result) =>
      result.status === 200 || result.status === 201 || result.status === 429,
  });
}
