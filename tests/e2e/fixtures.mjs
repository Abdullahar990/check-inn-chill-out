import { expect, test as base } from '@playwright/test';
import { watch } from '../checks.mjs';
import { fakeSupabase } from './fake-supabase.mjs';

export { expect };

// Every test gets the fake database, so none can reach a real one, and fails on console errors.
export const test = base.extend({
  dbOptions: [{}, { option: true }],
  allow: [null, { option: true }], // one pattern for console errors a test causes on purpose
  db: [async ({ page, dbOptions }, provide) => {
    const db = fakeSupabase(dbOptions);
    await db.install(page);
    await provide(db);
  }, { auto: true }],
  healthy: [async ({ page, allow }, provide) => {
    const check = watch(page, { allow: allow ? [allow] : [] });
    await provide();
    check();
  }, { auto: true }],
});

// Checks that set their own window size run once, in the desktop project.
export const once = () => test.skip(({ viewport }) => viewport.width < 700, 'sets its own widths');

export const sheet = (page) => page.locator('dialog.sheet');
export const card = (page, name) => page.getByRole('link', { name: new RegExp(name) });

export async function start(page, { name = 'Test Guest', role = 'guest', next } = {}) {
  await page.goto(next ? `/signup?next=${encodeURIComponent(next)}` : '/signup');
  await expect(page.getByRole('button', { name: 'Start demo' })).toBeEnabled();
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Role').selectOption(role);
  await page.getByRole('button', { name: 'Start demo' }).click();
  await expect(page).not.toHaveURL(/signup/);
}

export const stay = (from = 10, to = 12) => {
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  return { in: day(from), out: day(to) };
};

// Types both dates into the calendar of an open sheet.
export async function setDates(page, { in: from, out: to }) {
  const type = sheet(page).getByText('Type the dates instead'), open = sheet(page).locator('.date-button');
  await expect(type.or(open).first()).toBeVisible();
  if (!await type.isVisible()) await open.click();
  if (!await sheet(page).getByLabel('Check-in').isVisible()) await type.click();
  await sheet(page).getByLabel('Check-in').fill(from);
  await sheet(page).getByLabel('Check-out').fill(to);
}
// From the review step over the payment page to the booking.
export async function payNow(page) {
  await sheet(page).getByRole('button', { name: /^Pay \$/ }).click();
  await page.getByRole('link', { name: 'Pay now' }).click();
  await expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible();
}

export const loaded = (page) => expect(page.locator('.grid .card').first()).toBeVisible();

export const nav = (page, name) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).filter({ visible: true });
