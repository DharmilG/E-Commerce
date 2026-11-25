// Playwright: storefront search flow (9.Testing.md §6).
import { test, expect } from '@playwright/test';

test('suggest results appear for a known query', async ({ page }) => {
  await page.goto('/');

  const input = page.getByRole('searchbox').first();
  await expect(input).toBeVisible();
  await input.fill(process.env.SEARCH_QUERY ?? 'shoe');

  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(page.getByRole('option').first()).toBeVisible();

  await input.press('Enter');
  await expect(page).toHaveURL(/\/search|\/products/);
});
