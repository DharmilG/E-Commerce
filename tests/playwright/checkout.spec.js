// Playwright: checkout flow (9.Testing.md §6).
//
// Requires a seeded cart and a customer login; credentials come from the
// environment so no real PII or secret is checked in.
import { test, expect } from '@playwright/test';

const email = process.env.E2E_CUSTOMER_EMAIL ?? 'e2e-customer@ecom.test';
const password = process.env.E2E_CUSTOMER_PASSWORD ?? '';

test('checkout confirms an order', async ({ page }) => {
  test.skip(!password, 'E2E_CUSTOMER_PASSWORD is required for checkout');

  await page.goto('/signin');
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();

  await page.goto(process.env.PDP_PATH ?? '/products/e2e-fixture-product');
  await page.getByRole('button', { name: /add to cart/i }).first().click();
  await page.goto('/checkout');
  await page.getByRole('button', { name: /place order|pay now|confirm/i }).first().click();

  await expect(page.getByText(/order confirmed|thank you|order placed/i)).toBeVisible();
});
