#!/usr/bin/env node
/**
 * tst-004: opt-in visual-parity harness — final prototype vs rebuilt storefront.
 *
 * The prototype is a hash-router SPA, so file: URLs are not enough (Playwright's
 * browser harness rejects them and a hash alone has no origin). This serves the
 * one file over loopback and compares it against a Next dev server at the same
 * viewport. Routes that cannot render without backends are SKIPped with the
 * concrete missing dependency, never reported as a 0% diff.
 *
 *   pnpm test:visual-parity
 *   NEXT_BASE_URL=http://127.0.0.1:3000 pnpm test:visual-parity
 *
 * Exit code is 1 only for capture/diff FAIL; DIFF is a report, not a gate.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { stopAll, waitFor, sleep } from './e2e/support.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORKSPACE = fileURLToPath(new URL('../..', import.meta.url));
export const PROTOTYPE_PATH = process.env.PROTOTYPE_HTML
  ?? resolve(WORKSPACE, 'storefront.html');
export const NEXT_DIR = resolve(WORKSPACE, 'frontend/storefront');
export const OUT_DIR = resolve(ROOT, '.tmp/visual-parity');
export const VIEWPORTS = Object.freeze([
  { name: 'desktop', width: 1536, height: 900 },
  { name: 'mobile', width: 375, height: 812 },
]);

/** Service URL registry mirrors storefront/.env.example; env overrides win. */
export const SERVICE_URLS = Object.freeze({
  auth: process.env.AUTH_SVC_URL ?? 'http://localhost:4010',
  cms: process.env.CMS_BASE_URL ?? 'http://localhost:4050',
  catalog: process.env.CATALOG_SVC_URL ?? 'http://localhost:4020',
  cart: process.env.CART_SVC_URL ?? 'http://localhost:4030',
  order: process.env.ORDER_SVC_URL ?? 'http://localhost:4040',
  search: process.env.SEARCH_SVC_URL ?? 'http://localhost:4090',
  analytics: process.env.ANALYTICS_SVC_URL ?? 'http://localhost:4060',
});

/**
 * `requires` is the smallest set that makes a route meaningful on the Next
 * side. `guarded` routes additionally need an access cookie or proxy.ts
 * redirects them to /signin before anything renders.
 */
export const ROUTES = Object.freeze([
  { name: 'home', prototype: '#/', next: '/', requires: ['cms', 'catalog'] },
  { name: 'products', prototype: '#/products', next: '/products', requires: ['cms', 'catalog'] },
  {
    name: 'pdp',
    prototype: '#/product/ocean-linen-relaxed-shirt',
    next: '/products/ocean-linen-relaxed-shirt',
    requires: ['cms', 'catalog'],
  },
  { name: 'cart', prototype: '#/cart', next: '/cart', requires: ['cart', 'catalog'] },
  {
    name: 'checkout',
    prototype: '#/checkout',
    next: '/checkout',
    requires: ['cart', 'order', 'auth'],
    guarded: true,
  },
  {
    name: 'account',
    prototype: '#/account',
    next: '/account',
    requires: ['auth', 'order'],
    guarded: true,
  },
  { name: 'wishlist', prototype: '#/wishlist', next: '/wishlist', requires: ['auth', 'catalog'] },
  { name: 'compare', prototype: '#/compare', next: '/compare', requires: [] },
  { name: 'signin', prototype: '#/signin', next: '/signin', requires: [] },
  { name: 'blog', prototype: '#/blog', next: '/blog', requires: ['cms'] },
  { name: 'about', prototype: '#/about', next: '/about', requires: ['cms'] },
]);

/** A response of any status means the process is up; 401 is a valid answer. */
export async function probeServices(urls = SERVICE_URLS, fetchImpl = fetch) {
  const rows = await Promise.all(Object.entries(urls).map(async ([name, url]) => {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(1500) });
      return [name, { ok: true, url, detail: `HTTP ${response.status}` }];
    } catch (error) {
      return [name, { ok: false, url, detail: error.message.split('\n')[0] }];
    }
  }));
  return Object.fromEntries(rows);
}

export function skipReason(route, services = {}, env = {}) {
  if (route.guarded && !env.VISUAL_PARITY_ACCESS_COOKIE) {
    return `no VISUAL_PARITY_ACCESS_COOKIE: proxy redirects ${route.next} to /signin`;
  }
  const missing = route.requires.filter((name) => !services[name]?.ok);
  if (missing.length === 0) return null;
  const detail = missing.map((name) =>
    `${name} (${services[name]?.url ?? SERVICE_URLS[name]}: ${services[name]?.detail ?? 'not probed'})`);
  return `needs live ${detail.join(', ')}`;
}

export const changedRatio = (changedPixels, totalPixels) =>
  totalPixels > 0 ? changedPixels / totalPixels : 0;

/** Pixel ratio + a readable diff image; unequal dimensions are a hard FAIL. */
export function diffScreenshots(before, after, { threshold = 0.1 } = {}) {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`screenshot size mismatch: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, {
    threshold,
    includeAA: false,
    alpha: 0.1,
  });
  const total = a.width * a.height;
  return { changed, total, ratio: changedRatio(changed, total), image: PNG.sync.write(diff) };
}

async function isNextServer(base) {
  try {
    const response = await fetch(base, { signal: AbortSignal.timeout(8000) });
    const html = await response.text();
    return html.includes('/_next/');
  } catch {
    return false;
  }
}

function servePrototype(path) {
  const html = readFileSync(path);
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(html);
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function startNext(port) {
  const bin = resolve(NEXT_DIR, 'node_modules/next/dist/bin/next');
  if (!existsSync(bin)) throw new Error(`Next CLI not found at ${bin}; run pnpm install in ${NEXT_DIR}`);
  mkdirSync(OUT_DIR, { recursive: true });
  const fd = openSync(resolve(OUT_DIR, 'next-dev.log'), 'a');
  // Direct node invocation, not the pnpm shim: one known PID to tear down.
  const child = spawn(process.execPath, [bin, 'dev', '-p', String(port)], {
    cwd: NEXT_DIR,
    env: process.env,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
  });
  return { child, fd };
}

async function capture(page, url, file) {
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
  // Fonts arrive from an external CDN; a bounded wait keeps an offline runner
  // deterministic without hanging the whole pass.
  await page.evaluate(() => Promise.race([
    document.fonts.ready,
    new Promise((done) => setTimeout(done, 3000)),
  ]));
  // Product images are remote; an unloaded image would differ run to run.
  await page.evaluate(() => Promise.race([
    Promise.all(Array.from(document.images).map((image) => image.complete ? undefined : new Promise((done) => {
      image.addEventListener('load', done, { once: true });
      image.addEventListener('error', done, { once: true });
    }))),
    new Promise((done) => setTimeout(done, 4000)),
  ]));
  await sleep(300);
  const shot = await page.screenshot({ animations: 'disabled', caret: 'hide', fullPage: false });
  writeFileSync(file, shot);
  return { shot, url: page.url() };
}

async function main() {
  if (!existsSync(PROTOTYPE_PATH)) throw new Error(`prototype not found: ${PROTOTYPE_PATH}`);
  mkdirSync(OUT_DIR, { recursive: true });

  const results = [];
  const record = (status, name, detail) => {
    results.push({ status, name, detail });
    console.log(`${status}  ${name}${detail ? ` — ${detail}` : ''}`);
  };

  const { server, url: prototypeUrl } = await servePrototype(PROTOTYPE_PATH);
  console.log(`prototype served at ${prototypeUrl} (${PROTOTYPE_PATH})`);

  let running = [];
  let browser;
  try {
    const port = Number(process.env.NEXT_PORT ?? 3137);
    const nextBase = process.env.NEXT_BASE_URL ?? `http://127.0.0.1:${port}`;
    if (await isNextServer(nextBase)) {
      console.log(`using existing Next server at ${nextBase}`);
    } else {
      running = [await startNext(port)];
      console.log(`starting Next dev at ${nextBase} (log: ${resolve(OUT_DIR, 'next-dev.log')})`);
      await waitFor('Next dev server', () => isNextServer(nextBase), {
        timeoutMs: 180_000,
        intervalMs: 1000,
      });
    }

    const services = await probeServices();
    for (const [name, state] of Object.entries(services)) {
      console.log(`${state.ok ? 'READY' : 'DOWN'} ${name} ${state.url} (${state.detail})`);
    }

    browser = await chromium.launch({ headless: true });
    for (const route of ROUTES) {
      const reason = skipReason(route, services, process.env);
      if (reason !== null) {
        for (const viewport of VIEWPORTS) record('SKIP', `${route.name}/${viewport.name}`, reason);
        continue;
      }
      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
          reducedMotion: 'reduce',
          locale: 'en-US',
        });
        if (process.env.VISUAL_PARITY_ACCESS_COOKIE) {
          await context.addCookies([{
            name: 'sf_at',
            value: process.env.VISUAL_PARITY_ACCESS_COOKIE,
            url: nextBase,
          }]);
        }
        const label = `${route.name}/${viewport.name}`;
        const prefix = resolve(OUT_DIR, `${route.name}-${viewport.name}`);
        try {
          const pages = await Promise.all([context.newPage(), context.newPage()]);
          const oldShot = await capture(pages[0], `${prototypeUrl}/${route.prototype}`, `${prefix}-prototype.png`);
          const newShot = await capture(pages[1], `${nextBase}${route.next}`, `${prefix}-next.png`);

          const landed = new URL(newShot.url).pathname;
          if (landed !== route.next) {
            record('SKIP', label, `Next redirected ${route.next} to ${landed}`);
            continue;
          }

          const diff = diffScreenshots(oldShot.shot, newShot.shot);
          writeFileSync(`${prefix}-diff.png`, diff.image);
          const percent = (diff.ratio * 100).toFixed(2);
          record(diff.changed === 0 ? 'PASS' : 'DIFF', label,
            `changed ${percent}% (${diff.changed}/${diff.total}px) ${prefix}-diff.png`);
        } catch (error) {
          record('FAIL', label, error.message.split('\n')[0]);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    if (browser) await browser.close();
    await stopAll(running);
    server.closeAllConnections?.();
    await new Promise((done) => server.close(done));
  }

  const tally = (status) => results.filter((result) => result.status === status).length;
  console.log(`summary: ${tally('PASS')} PASS, ${tally('DIFF')} DIFF, ${tally('SKIP')} SKIP, ${tally('FAIL')} FAIL`);
  if (tally('FAIL') > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`FAIL  harness — ${error.stack ?? error.message}`);
    process.exitCode = 1;
  });
}
