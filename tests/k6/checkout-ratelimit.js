// k6: checkout rate limit, sustained load must start returning 429 (tst-003).
//
// 9.Testing.md §7: `checkout-ratelimit.js` (5/s -> 429). Each VU sends a
// checkout with a unique idempotency key so the limiter, not dedupe, is measured.
// The threshold is on an aggregate counter, not on a single request, because a
// 200 response is the correct answer for the requests under the limit.
//
//   BASE_URL=http://127.0.0.1 CART_ID=<uuid> TOKEN=<bearer> \
//     k6 run tests/k6/checkout-ratelimit.js
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL, jsonHeaders, requireEnv } from './config.js';

const CART_ID = requireEnv('CART_ID');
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
  const response = http.post(
    `${BASE_URL}/api/order/v1/checkout`,
    JSON.stringify({ cartId: CART_ID, idempotencyKey: `${__VU}-${__ITER}` }),
    { headers: jsonHeaders({ Authorization: `Bearer ${TOKEN}` }) },
  );
  if (response.status === 429) rateLimited.add(1);
  check(response, {
    'accepted or rate-limited': (result) =>
      result.status === 200 || result.status === 201 || result.status === 429,
  });
}
