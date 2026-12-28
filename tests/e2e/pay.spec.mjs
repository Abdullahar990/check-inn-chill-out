// Two guests, one room: the built app, a real local database and a fake Stripe. Only where CI has started a local Supabase.
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { fakeStripe } from '../api/fake-stripe.mjs';
import { expectAccessible, watch } from '../checks.mjs';

const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
const LOCAL = /^NEXT_PUBLIC_SUPABASE_URL=["']?http:\/\/(127\.0\.0\.1|localhost):/m.test(env);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

test.describe('@db', () => {
  test.skip(!LOCAL, 'needs a local Supabase');
  test.describe.configure({ mode: 'serial' });
  let stripe, db, where;

  test.beforeAll(async () => {
    db = await import('../db/pool.mjs');
    await db.admin.query("insert into checkinn.server_key (hash) values (sha256('browser-tests')) on conflict (only_row) do update set hash = excluded.hash");
    stripe = fakeStripe({ port: 3411, webhookUrl: 'http://127.0.0.1:3410/api/stripe/webhook' });
    await stripe.start();
    where = await db.hotel(1);
  });
  test.afterAll(async () => { await stripe?.stop(); await db?.close(); });

  const sheet = (page) => page.locator('dialog.sheet');
  async function open(browser, name) {
    const page = await (await browser.newContext(test.info().project.use)).newPage();
    // Every refusal here is asked for: the second guest runs into the first.
    page.healthy = watch(page, { allow: [/409/] });
    await page.goto(`/signup?next=${encodeURIComponent(`/Payment?id=${where}&in=${day(10)}&out=${day(12)}`)}`);
    await page.getByLabel('Username').fill(name);
    await page.getByRole('button', { name: 'Start demo' }).click();
    await expect(sheet(page).getByRole('button', { name: 'Pay $200' })).toBeEnabled();
    return page;
  }

  test('both want the last room: one pays, the other is told; after the first gives up, the second books, cancels and is refunded', async ({ browser }) => {
    const [ann, bob] = [await open(browser, 'Ann Guest'), await open(browser, 'Bob Guest')];
    const press = (page) => sheet(page).getByRole('button', { name: 'Pay $200' }).click();
    await Promise.all([press(ann), press(bob)]);
    const paying = (page) => page.getByRole('heading', { name: 'Pay $200' });
    const told = (page) => sheet(page).getByText(/^Someone is paying for the last room\. It may be free again at \d\d:\d\d\.$/);
    for (const page of [ann, bob]) await expect(paying(page).or(told(page))).toBeVisible();
    const first = await paying(ann).isVisible() ? ann : bob, second = first === ann ? bob : ann;
    await expect(paying(first)).toBeVisible();
    await expect(told(second)).toBeVisible();
    await expect(sheet(second)).not.toContainText(/Ann|Bob/);
    await expectAccessible(second);

    await first.getByRole('link', { name: 'Back to the shop' }).click();
    await expect(first.getByRole('heading', { name: 'Payment cancelled' })).toBeVisible();

    await sheet(second).getByRole('button', { name: 'Try again' }).click();
    await second.getByRole('button', { name: 'Pay with a declined card' }).click();
    await expect(second.getByText('Your card was declined.')).toBeVisible();
    await second.getByRole('button', { name: 'Pay', exact: true }).click();
    await expect(second.getByRole('heading', { name: 'You are booked' })).toBeVisible();
    await expect(second.locator('.facts')).toContainText('Paid with a test card');

    // The first guest now hears that the room is really gone.
    await first.getByRole('button', { name: 'Try again with these dates' }).click();
    await expect(sheet(first)).toContainText('No room is free on these dates.');

    await second.goto('/UserInfo');
    await second.getByRole('button', { name: 'Cancel booking' }).click();
    await sheet(second).getByRole('button', { name: 'Cancel booking' }).click();
    await expect(second.locator('.trip')).toContainText('Refunded in full');
    expect(stripe.refunds).toHaveLength(1);
    for (const page of [first, second]) { page.healthy(); await page.context().close(); }
  });

  test('the webhook never comes: the return page books the stay', async ({ browser }) => {
    stripe.webhooks = false;
    where = await db.hotel(1);
    const page = await open(browser, 'Cat Guest');
    await sheet(page).getByRole('button', { name: 'Pay $200' }).click();
    await page.getByRole('button', { name: 'Pay', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible();
    page.healthy();
    await page.context().close();
  });
});
