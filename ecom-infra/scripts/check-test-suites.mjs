#!/usr/bin/env node
/**
 * Static gate for tst-003. The suites need a live stack, so this proves the
 * claimed coverage maps to real files and that neither suite is silently
 * enabled in the local/CI gate. It does not prove the suites pass.
 *
 *   node scripts/check-test-suites.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const K6_FILES = [
  'cart-mutation.js',
  'pdp-400-variants.js',
  'suggest-burst.js',
  'checkout-ratelimit.js',
];
const PLAYWRIGHT_FILES = [
  'search.spec.js',
  'cart.spec.js',
  'checkout.spec.js',
  'cms-publish.spec.js',
];

export function checkSuiteFiles(load) {
  const errors = [];
  for (const file of K6_FILES) {
    const body = load(`tests/k6/${file}`);
    if (!body.includes("from 'k6/http'")) errors.push(`${file} is not a k6 script`);
    if (!body.includes('export const options')) errors.push(`${file} has no options/thresholds`);
  }
  for (const file of PLAYWRIGHT_FILES) {
    const body = load(`tests/playwright/${file}`);
    if (!body.includes("from '@playwright/test'")) errors.push(`${file} is not a Playwright spec`);
    if (!body.includes('test(')) errors.push(`${file} has no tests`);
  }
  const config = load('tests/playwright/playwright.config.js');
  if (!config.includes('BASE_URL')) errors.push('Playwright base URL is not configurable');
  return errors;
}

export function checkThresholds(load) {
  const errors = [];
  const cart = load('tests/k6/cart-mutation.js');
  const helper = load('tests/k6/config.js');
  if (!cart.includes('p(99)<100') && !(cart.includes('thresholds(100)') && helper.includes('p(99)<'))) {
    errors.push('cart mutation lost its p99<100 threshold');
  }
  const suggest = load('tests/k6/suggest-burst.js');
  if (!suggest.includes('SUGGEST_MODE') || !/COLD \? 300 : 100/.test(suggest)) errors.push('suggest burst lost cold/warm thresholds');
  const checkout = load('tests/k6/checkout-ratelimit.js');
  if (!checkout.includes("new Counter('rate_limited')") || !checkout.includes('count>0')) {
    errors.push('checkout rate limit has no aggregate 429 assertion');
  }
  return errors;
}

/** The acceptance criterion is honesty: every claim is mapped, gaps stay listed. */
export function checkLedger(doc, load) {
  const errors = [];
  for (const file of [...K6_FILES, ...PLAYWRIGHT_FILES]) {
    if (!doc.includes(file)) errors.push(`coverage ledger omits ${file}`);
  }
  for (const gap of ['axe', 'screenshot', 'Lighthouse']) {
    if (!doc.toLowerCase().includes(gap.toLowerCase())) errors.push(`coverage ledger hides the ${gap} gap`);
  }
  if (!doc.toLowerCase().includes('unverified')) errors.push('coverage ledger does not mark suites unverified');
  const pkg = JSON.parse(load('package.json'));
  if (/k6|playwright/.test(pkg.scripts['test:local'])) errors.push('live suites leaked into the local gate');
  const reusable = load('ci/reusable-build.yml');
  if (/k6 run|playwright/.test(reusable)) errors.push('live suites leaked into CI by default');
  return errors;
}

function main() {
  const load = read;
  const errors = [
    ...checkSuiteFiles(load),
    ...checkThresholds(load),
    ...checkLedger(read('tests/README.md'), load),
  ];
  for (const error of errors) console.log(`FAIL  ${error}`);
  console.log(errors.length === 0
    ? 'test suite static gate passed (suites were not run)'
    : `\ntest suite static gate: ${errors.length} failure(s)`);
  if (errors.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
