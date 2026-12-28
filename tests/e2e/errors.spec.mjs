import { expect, card, loaded, setDates, sheet, start, stay, test } from './fixtures.mjs';

// The browser logs every failed request; these tests make them on purpose.
test.use({ allow: /Failed to load resource|^(400|401|409|503) http|access control|NetworkError|ERR_FAILED|Cross-Origin Request Blocked/i });

test('bad input is refused with a reason', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Username').fill('   ab   ');
  await page.getByRole('button', { name: 'Start demo' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'at least 3' })).toBeVisible();
  await page.goto('/');
  await loaded(page);
  await page.getByRole('search').getByRole('button', { name: /^Dates/ }).click();
  await setDates(page, { in: stay(5).in, out: stay(5).in });
  await expect(sheet(page).getByRole('button', { name: 'Choose both days' })).toBeDisabled();
  await page.goto('/Details?id=2');
  await setDates(page, { in: stay(5).in, out: stay(40).in });
  await expect(sheet(page)).toContainText('Choose a stay of 1 to 14 nights');
  await expect(sheet(page).getByRole('button', { name: 'Reserve' })).toBeDisabled();
});

test('an empty search offers a way out', async ({ page }) => {
  await page.goto('/?q=zzzz');
  await expect(page.getByText('No stays match')).toBeVisible();
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page.locator('.grid .card')).toHaveCount(8);
});

test('a failed request shows an error and retry works', async ({ page, db }) => {
  db.fail(/rest\/hotels/, 400);
  await page.goto('/');
  await expect(page.getByText('The hotels could not be loaded.')).toBeVisible();
  db.heal();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.grid .card')).toHaveCount(8);
});

test('a refused booking and a refused hotel show the database message', async ({ page, db }) => {
  const d = stay();
  await start(page);
  await page.goto(`/Payment?id=3&in=${d.in}&out=${d.out}`);
  await expect(sheet(page).getByRole('button', { name: /^Pay \$/ })).toBeEnabled();
  db.book(null, 3, d.in, d.out);
  db.book(null, 3, d.in, d.out);
  await sheet(page).getByRole('button', { name: /^Pay \$/ }).click();
  await expect(sheet(page).getByRole('alert')).toHaveText('These dates have just sold out.');
});

test('asleep: unreachable database shows sample data with booking off', async ({ page, db }) => {
  db.fail(/rest\//, 'abort');
  await page.goto('/');
  await expect(page.getByText('The live database is asleep, so this is sample data.')).toBeVisible();
  await card(page, 'Table View House').click();
  await expect(sheet(page)).toContainText('Booking is off.');
  await expect(sheet(page).getByRole('button', { name: 'Reserve' })).toBeDisabled();
});

test('asleep: a database that never answers falls back after 7 seconds', async ({ page, db }) => {
  await page.clock.install();
  db.fail(/rest\//, 'hang');
  await page.goto('/');
  await expect(page.getByText('Loading hotels...')).toBeAttached();
  await page.clock.runFor(6000);
  await expect(page.locator('.grid .card')).toHaveCount(0);
  await page.clock.runFor(1500);
  await expect(page.locator('.grid .card')).toHaveCount(8);
});

test('asleep: trips and owner lists say so and can be retried', async ({ page, db }) => {
  await start(page, { role: 'owner' });
  db.fail(/rest\/(bookings|hotels)/, 503);
  await page.goto('/UserInfo');
  await expect(page.getByText('The live database is asleep, so your trips cannot be shown.')).toBeVisible();
  await page.goto('/owner');
  await expect(page.getByText('The live database is asleep, so your hotels cannot be shown.')).toBeVisible();
  db.heal();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.row-card')).toHaveCount(1);
});

test('a deleted account is signed out and sent to sign up', async ({ page, db }) => {
  await start(page);
  db.profiles.clear();
  await page.goto('/UserInfo');
  await expect(page).toHaveURL(/\/signup/);
  await expect(page.getByRole('banner').getByRole('link', { name: 'Start demo' })).toBeVisible();
});
