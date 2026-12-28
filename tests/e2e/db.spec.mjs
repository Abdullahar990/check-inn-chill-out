// The owner's real journey against the Supabase that CI starts from supabase/migrations. Never the live one.
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { watch } from '../checks.mjs';

const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.match(/^NEXT_PUBLIC_SUPABASE_URL=["']?([^"'\n]*)/m)?.[1] ?? '';
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/;

// With pay.spec.mjs five anonymous sign-ins per CI job, under the limit of 30 an hour. The guest's journey is there.
test.describe('@db', () => {
  test.skip(!LOCAL.test(url), 'needs a local Supabase');
  let healthy;
  test.beforeEach(async ({ page }) => {
    // A second guard: a build pointing anywhere else cannot send a request.
    await page.route(/\/(rest|auth)\/v1\//, (route) => (LOCAL.test(route.request().url()) ? route.continue() : route.abort()));
    healthy = watch(page);
  });
  test.afterEach(() => healthy?.());

  async function start(page, name, role) {
    await page.goto('/signup');
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Role').selectOption(role);
    await page.getByRole('button', { name: 'Start demo' }).click();
    await expect(page).not.toHaveURL(/signup/);
  }
  const sheet = (page) => page.locator('dialog.sheet');

  test('an owner adds, edits and deletes a hotel', async ({ page }) => {
    await start(page, 'CI Owner', 'owner');
    await page.getByRole('button', { name: 'Add hotel' }).click();
    await sheet(page).getByLabel('Hotel name').fill('CI Harbour Inn');
    await sheet(page).getByLabel('Location').fill('Karachi, Pakistan');
    await sheet(page).getByLabel('Price per night').fill('90');
    await sheet(page).getByLabel('Rooms').fill('2');
    await sheet(page).getByRole('button', { name: 'Add hotel' }).click();
    const mine = page.locator('.row-card', { hasText: 'CI Harbour Inn' });
    await expect(mine).toContainText('$90 a night, 2 rooms');
    await mine.getByRole('button', { name: /Edit/ }).click();
    await sheet(page).getByLabel('Price per night').fill('95');
    await sheet(page).getByRole('button', { name: 'Save' }).click();
    await expect(mine).toContainText('$95 a night');
    await mine.getByRole('button', { name: /Delete/ }).click();
    await sheet(page).getByRole('button', { name: 'Delete hotel' }).click();
    await expect(mine).toHaveCount(0);
  });
});
