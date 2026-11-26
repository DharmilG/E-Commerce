// §6 coverage the prior ledger left open: axe a11y scan, screenshot baseline,
// and the static half of the Lighthouse SEO claims. Lighthouse itself is not a
// dependency of this repo; the checks below assert the same DOM/HTTP facts.
//
// Run with: pnpm test:a11y-seo
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';

const AXE_PATH = process.env.AXE_CORE_PATH
  ?? resolve('E:/E-Commerce/frontend/storefront/node_modules/.pnpm/axe-core@4.14.1/node_modules/axe-core/axe.min.js');
const SHOT_DIR = resolve('.tmp/screenshots');

test('axe: home page has no WCAG A/AA violations', async ({ page }) => {
  test.skip(!existsSync(AXE_PATH), `axe-core not found at ${AXE_PATH}`);
  await page.goto('/');
  await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async () => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  }));
  const summary = result.violations.map((v) => `${v.id}(${v.nodes.length})`).join(', ');
  expect(result.violations, `axe violations: ${summary}`).toHaveLength(0);
});

test('a11y: interactive controls have accessible names and search is keyboard reachable', async ({ page }) => {
  await page.goto('/');
  const unnamed = await page.locator('button, a, [role="button"]').evaluateAll((nodes) =>
    nodes.filter((node) => {
      const label = node.getAttribute('aria-label') ?? node.getAttribute('title');
      return !label && !(node.textContent ?? '').trim();
    }).map((node) => node.outerHTML.slice(0, 120)));
  expect(unnamed, `unnamed controls: ${unnamed.join(' | ')}`).toHaveLength(0);
  await page.getByRole('button', { name: /search/i }).first().click();
  const search = page.getByRole('searchbox').first();
  await expect(search).toBeVisible();
  await page.keyboard.press('Tab');
  const focus = await search.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      visible: el.matches(':focus-visible'),
      outline: style.outlineStyle,
      shadow: style.boxShadow,
    };
  });
  expect(focus.visible, 'searchbox did not receive keyboard focus').toBe(true);
  expect(focus.outline !== 'none' || focus.shadow !== 'none', 'focus-visible ring missing').toBe(true);
});

test('a11y: reduced motion is honoured', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const animated = await page.locator('*').evaluateAll((nodes) =>
    nodes.filter((node) => {
      const style = getComputedStyle(node);
      return style.animationName !== 'none' && parseFloat(style.animationDuration || '0') > 0;
    }).length);
  expect(animated, `${animated} animated nodes while reduced-motion=reduce`).toBe(0);
});

test('SEO: unique title/canonical and discoverable sitemap + robots', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('title')).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('lang', /.+/);
  for (const path of ['/sitemap.xml', '/robots.txt']) {
    const response = await request.get(path);
    expect(response.status(), `${path} -> ${response.status()}`).toBe(200);
  }
});

test('SEO: metadata and JSON-LD are present', async ({ page }) => {
  await page.goto('/');
  const meta = await page.evaluate(() => ({
    og: document.querySelectorAll('meta[property^="og:"]').length,
    description: document.querySelectorAll('meta[name="description"]').length,
    jsonLd: document.querySelectorAll('script[type="application/ld+json"]').length,
  }));
  expect(meta.og, 'Open Graph tags missing').toBeGreaterThan(0);
  expect(meta.description, 'meta description missing').toBeGreaterThan(0);
  expect(meta.jsonLd, 'JSON-LD missing').toBeGreaterThan(0);
});

test('visual: homepage screenshot baseline', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(SHOT_DIR, { recursive: true });
  const target = resolve(SHOT_DIR, 'home-1280.png');
  const shot = await page.screenshot({ fullPage: false });
  if (existsSync(target)) {
    const { readFileSync } = await import('node:fs');
    expect(Buffer.compare(shot, readFileSync(target)), 'homepage screenshot changed').toBe(0);
  } else {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(target, shot);
    console.log(`baseline created: ${target} (no comparison on first run)`);
  }
});
