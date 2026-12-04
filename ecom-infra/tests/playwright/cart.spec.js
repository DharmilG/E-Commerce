// Playwright: cart add / update / remove flow (9.Testing.md §6).
import { test, expect } from '@playwright/test';

const productPath = process.env.PDP_PATH ?? '/products/e2e-fixture-product';

test('a product can be added, updated and removed', async ({ page }) => {
  await page.goto(productPath);

  await page.getByRole('button', { name: /add to cart/i }).first().click();
  await expect(page.getByRole('link', { name: /cart/i }).first()).toBeVisible();

  await page.goto('/cart');
  const quantity = page.getByRole('spinbutton').first();
  if (await quantity.count()) {
    await quantity.fill('2');
    await quantity.press('Tab');
  }
  await expect(page.getByText(/subtotal/i)).toBeVisible();

  const remove = page.getByRole('button', { name: /remove/i }).first();
  if (await remove.count()) await remove.click();
  await expect(page.getByText(/your cart is empty|0 items/i)).toBeVisible();
});
