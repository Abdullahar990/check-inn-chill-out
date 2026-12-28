// npm run sandbox [folder] : five payments by hand-like clicks on the live site, against the real Stripe sandbox, with pictures:
// success, declined card, 3D Secure, a payment that is given up, and a refund. It uses about 30 of the sandbox's requests.
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { SITE } from './setup.mjs';

const folder = process.argv[2] ?? 'sandbox-pictures';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let from = 40 + Math.floor(Math.random() * 200); // far ahead, so real visitors are not in the way

export async function open(site = process.env.SITE ?? SITE) {
  const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.SHOW });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })).newPage();
  await page.goto(`${site}/signup`);
  await page.getByLabel('Username').fill('Sandbox Test');
  await page.getByRole('button', { name: 'Start demo' }).click();
  await page.waitForURL(`${site}/`);
  mkdirSync(folder, { recursive: true });
  let n = 0;
  const visit = { site, page, close: () => browser.close(), shot: (name) => page.screenshot({ path: `${folder}/${String(++n).padStart(2, '0')}-${name}.png` }) };
  return visit;
}

// Up to Stripe's page, with the card filled in.
export async function toStripe({ page, site }, card) {
  from += 3;
  await page.goto(`${site}/Payment?id=2&in=${day(from)}&out=${day(from + 2)}`);
  await page.getByRole('button', { name: /^Pay \$/ }).click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 });
  await expect(page.locator('#cardNumber')).toBeVisible({ timeout: 30_000 });
  const email = page.locator('#email');
  if (await email.count()) await email.fill('guest@example.com');
  await fillCard(page, card);
}
async function fillCard(page, card) {
  await page.locator('#cardNumber').fill(card);
  await page.locator('#cardExpiry').fill('12 / 34');
  await page.locator('#cardCvc').fill('123');
  await page.locator('#billingName').fill('Sandbox Test');
  const country = page.locator('#billingCountry');
  if (await country.count()) await country.selectOption('PK');
}
const submit = (page) => page.getByTestId('hosted-payment-submit-button').click();
const booked = (page) => expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible({ timeout: 45_000 });

export async function book(visit, name) {
  await toStripe(visit, '4242424242424242');
  await visit.shot(`${name}-stripe`);
  await submit(visit.page);
  await booked(visit.page);
  await visit.shot(`${name}-booked`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const visit = await open(), { page, shot } = visit;
  try {
    await book(visit, 'success');

    await toStripe(visit, '4000000000000002');
    await submit(page);
    await expect(page.getByText(/declined/i).first()).toBeVisible({ timeout: 30_000 });
    await shot('declined');

    await page.getByRole('link', { name: /back/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Payment cancelled' })).toBeVisible({ timeout: 30_000 });
    await shot('given-up');

    await toStripe(visit, '4000000000003220');
    await submit(page);
    const challenge = page.frameLocator('iframe[src*="three-ds-2-challenge"], iframe[name^="__privateStripeFrame"]').frameLocator('#challengeFrame');
    await expect(challenge.locator('#test-source-authorize-3ds')).toBeVisible({ timeout: 45_000 });
    await shot('3d-secure-question');
    await challenge.locator('#test-source-authorize-3ds').click();
    await booked(page);
    await shot('3d-secure-booked');

    await page.getByRole('button', { name: 'Cancel booking' }).click();
    await page.locator('dialog.sheet').getByRole('button', { name: 'Cancel booking' }).click();
    await expect(page.locator('.facts')).toContainText('Refunded in full', { timeout: 30_000 });
    await shot('refunded');
    console.log(`All five worked. Pictures: ${folder}/`);
  } catch (error) {
    await shot('stopped-here');
    throw error;
  } finally {
    await visit.close();
  }
}
