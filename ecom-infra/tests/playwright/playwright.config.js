// Playwright browser suites for tst-003. Gated on a live stack on purpose —
// CI does not boot the whole platform for every run (9.Testing.md §7 decision).
//
//   BASE_URL=http://127.0.0.1 pnpm test:e2e
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    extraHTTPHeaders: process.env.INTERNAL_SERVICE_KEY
      ? { 'x-service-key': process.env.INTERNAL_SERVICE_KEY }
      : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
