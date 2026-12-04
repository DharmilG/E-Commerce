/** Stack-free tests for the opt-in visual-parity harness (tst-004). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import {
  ROUTES,
  VIEWPORTS,
  SERVICE_URLS,
  changedRatio,
  diffScreenshots,
  probeServices,
  skipReason,
} from './visual-parity.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ready = Object.fromEntries(Object.keys(SERVICE_URLS).map((name) => [name, { ok: true }]));

test('all eleven comparable routes have a prototype hash and a Next path', () => {
  assert.deepEqual(ROUTES.map((route) => route.name), [
    'home', 'products', 'pdp', 'cart', 'checkout', 'account', 'wishlist',
    'compare', 'signin', 'blog', 'about',
  ]);
  for (const route of ROUTES) {
    assert.match(route.prototype, /^#\//, route.name);
    assert.match(route.next, /^\//, route.name);
  }
  assert.deepEqual(VIEWPORTS.map(({ width, height }) => `${width}x${height}`), ['1536x900', '375x812']);
});

test('only guarded routes need an access cookie', () => {
  assert.equal(skipReason(ROUTES.find((route) => route.name === 'account'), ready, {}),
    'no VISUAL_PARITY_ACCESS_COOKIE: proxy redirects /account to /signin');
  assert.equal(skipReason(ROUTES.find((route) => route.name === 'compare'), ready, {}), null);
  assert.equal(skipReason(ROUTES.find((route) => route.name === 'home'), ready, {}), null);
});

test('an unreachable backend produces a named SKIP reason', () => {
  const down = { ...ready, cms: { ok: false, url: 'http://localhost:4050', detail: 'ECONNREFUSED' } };
  const reason = skipReason(ROUTES.find((route) => route.name === 'blog'), down, {});
  assert.match(reason, /needs live cms/);
  assert.match(reason, /ECONNREFUSED/);
  assert.equal(skipReason(ROUTES.find((route) => route.name === 'compare'), down, {}), null);
});

test('service probe treats HTTP 401 as reachable', async () => {
  const fetchImpl = async () => ({ status: 401 });
  const result = await probeServices({ auth: 'http://auth.test' }, fetchImpl);
  assert.equal(result.auth.ok, true);
  assert.equal(result.auth.detail, 'HTTP 401');
});

test('diff reports a changed ratio and rejects different sizes', () => {
  const image = (data, width = 2, height = 1) => {
    const png = new PNG({ width, height });
    png.data.set(data);
    return PNG.sync.write(png);
  };
  const black = image([0, 0, 0, 255, 0, 0, 0, 255]);
  const onePixel = image([0, 0, 0, 255, 255, 255, 255, 255]);
  const { changed, total, ratio } = diffScreenshots(black, onePixel);
  assert.equal(changed, 1);
  assert.equal(total, 2);
  assert.equal(ratio, 0.5);
  assert.equal(changedRatio(0, 0), 0);
  assert.throws(() => diffScreenshots(black, image([0, 0, 0, 255], 1, 1)), /size mismatch/);
});

test('the harness stays opt-in: no default gate or CI job runs it', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts['test:visual-parity'], /visual-parity\.mjs/);
  assert.doesNotMatch(pkg.scripts['test:local'], /visual-parity/);
  assert.doesNotMatch(read('ci/reusable-build.yml'), /visual-parity/);
});
