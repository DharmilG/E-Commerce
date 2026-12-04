// Playwright: CMS publish -> storefront reflect (9.Testing.md §6).
//
// The CMS writes through its own admin route; the storefront sees the change
// via the HTTP revalidation arrow, never through Kafka.
import { test, expect } from '@playwright/test';

const serviceKey = process.env.INTERNAL_SERVICE_KEY ?? 'local-internal-service-key-1234';
const sectionKey = process.env.E2E_SECTION_KEY ?? 'home-hero';
const storefrontPath = process.env.E2E_SECTION_PATH ?? '/';

test('a CMS section edit reaches the storefront', async ({ page, request }) => {
  const title = `e2e reflected ${Date.now()}`;

  const response = await request.patch(`/api/cms/v1/cms/admin/sections/${sectionKey}`, {
    headers: { 'x-service-key': serviceKey },
    data: { title },
  });
  test.skip(response.status() === 404, 'fixture section not seeded; run pnpm seed:demo first');
  expect(response.ok()).toBeTruthy();

  await page.goto(storefrontPath);
  await expect(page.getByText(title)).toBeVisible();
});
