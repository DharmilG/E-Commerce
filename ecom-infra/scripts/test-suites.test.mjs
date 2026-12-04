/** Local, stack-free tests for the tst-003 suite wiring. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkSuiteFiles, checkThresholds, checkLedger } from './check-test-suites.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const K6 = ['cart-mutation', 'pdp-400-variants', 'suggest-burst', 'checkout-ratelimit'];
const PW = ['search', 'cart', 'checkout', 'cms-publish'];

test('all claimed suites exist and use the right runner', () => {
  assert.deepEqual(checkSuiteFiles(read), []);
});

test('a missing Playwright flow is caught', () => {
  assert.ok(checkSuiteFiles((path) => path.includes('cms-publish') ? '' : read(path))
    .some((error) => error.includes('cms-publish.spec.js')));
});

test('thresholds and the aggregate 429 assertion survive', () => {
  assert.deepEqual(checkThresholds(read), []);
  const weakened = (path) => path.includes('checkout-ratelimit') ? read(path).replace('count>0', 'count>99') : read(path);
  assert.ok(checkThresholds(weakened).some((error) => error.includes('aggregate 429')));
});

test('coverage ledger maps every claim and keeps the gaps visible', () => {
  assert.deepEqual(checkLedger(read('tests/README.md'), read), []);
  const dishonest = read('tests/README.md').replace(/screenshot/gi, 'coverage');
  assert.ok(checkLedger(dishonest, read).some((error) => error.includes('screenshot')));
});

test('every suite file parses as JavaScript', () => {
  for (const name of K6) {
    const file = fileURLToPath(new URL(`../tests/k6/${name}.js`, import.meta.url));
    execFileSync(process.execPath, ['--check', file]);
  }
  for (const name of PW) {
    const file = fileURLToPath(new URL(`../tests/playwright/${name}.spec.js`, import.meta.url));
    execFileSync(process.execPath, ['--check', file]);
  }
  execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../tests/k6/config.js', import.meta.url))]);
  execFileSync(process.execPath, ['--check', fileURLToPath(new URL('../tests/playwright/playwright.config.js', import.meta.url))]);
});
