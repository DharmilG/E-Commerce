// k6: cart mutation against a seeded 200-line-item cart (tst-003).
//
// 9.Testing.md §2/§7: P99 < 100ms. One outbox INSERT on the request path, no
// broker call. Each VU adds one line then removes it, so the cart stays at 200.
//
//   BASE_URL=http://127.0.0.1 CART_ID=<uuid> PRODUCT_ID=<uuid> \
//     k6 run tests/k6/cart-mutation.js
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, jsonHeaders, requireEnv, thresholds } from './config.js';

const CART_ID = requireEnv('CART_ID');
const PRODUCT_ID = requireEnv('PRODUCT_ID');
// Each VU gets its own seeded variant so the cart's unique (cart, product,
// variant) index does not turn concurrency into 409s.
const VARIANT_IDS = (__ENV.VARIANT_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean);
const VARIANT_ID = VARIANT_IDS.length
  ? VARIANT_IDS[(__VU - 1) % VARIANT_IDS.length]
  : (__ENV.VARIANT_ID ?? null);

export const options = {
  scenarios: {
    mutations: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [{ duration: '30s', target: 10 }, { duration: '30s', target: 20 }],
      gracefulRampDown: '5s',
    },
  },
  thresholds: thresholds(100),
};

// The guard reads a guest identity from x-session-id, not x-cart-id.
const identity = () => ({
  'x-session-id': CART_ID,
  'x-idempotency-key': `k6-cart-${__VU}-${__ITER}`,
});

export default function () {
  const headers = jsonHeaders(identity());
  const body = JSON.stringify({ productId: PRODUCT_ID, variantId: VARIANT_ID, qty: 1 });

  const added = http.post(`${BASE_URL}/api/cart/cart/items`, body, { headers });
  check(added, { 'add accepted': (response) => response.status === 200 || response.status === 201 });

  let itemId = null;
  if (added.status === 200 || added.status === 201) {
    try { itemId = added.json('id'); } catch { itemId = null; }
  }
  if (itemId) {
    const removed = http.del(`${BASE_URL}/api/cart/v1/cart/items/${itemId}`, null, { headers });
    check(removed, { 'remove accepted': (response) => response.status === 200 || response.status === 204 });
  }
}
