import { expect, card, loaded, nav, sheet, start, stay, test } from './fixtures.mjs';

test('guest: search, city, hotel, dates, reserve, start demo, confirm, trips, cancel', async ({ page }) => {
  const dates = stay();
  await page.goto('/');
  await loaded(page);
  const search = page.getByRole('search');
  await search.getByLabel('Where').fill('paulista');
  await search.getByLabel('Check-in').fill(dates.in);
  await search.getByLabel('Check-out').fill(dates.out);
  await search.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\?q=paulista/);
  await expect(page.locator('.grid .card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Sao Paulo' }).click();
  await card(page, 'Paulista Rooms').click();
  await expect(page).toHaveURL(`/Details?id=2&in=${dates.in}&out=${dates.out}`);
  await expect(sheet(page)).toContainText('5 of 5 rooms free');
  await expect(sheet(page)).toContainText('2 nights, total $160');
  await sheet(page).getByRole('button', { name: 'Reserve' }).click();

  await expect(page).toHaveURL(/signup\?next=/);
  await page.getByLabel('Username').fill('Ada Guest');
  await page.getByRole('button', { name: 'Start demo' }).click();
  await expect(sheet(page)).toContainText('2 nights, total $160');
  await sheet(page).getByRole('button', { name: 'Reserve' }).click();
  await expect(page).toHaveURL(/\/Payment\?id=2/);
  await expect(sheet(page)).toContainText('Simulated payment. No card details are asked for or stored.');
  await expect(sheet(page).getByRole('heading').first()).toBeFocused();
  await sheet(page).getByRole('button', { name: 'Confirm booking (no payment)' }).click();

  await expect(page).toHaveURL('/UserInfo');
  await expect(page.locator('.toast')).toHaveText('Booked. It is in your trips.');
  const trip = page.locator('.trip');
  await expect(trip).toContainText('Confirmed');
  await trip.getByRole('button', { name: 'Cancel booking' }).click();
  await sheet(page).getByRole('button', { name: 'Keep it' }).click();
  await expect(trip).toContainText('Confirmed');
  await trip.getByRole('button', { name: 'Cancel booking' }).click();
  await sheet(page).getByRole('button', { name: 'Cancel booking' }).click();
  await expect(trip).toContainText('Cancelled');
});

test('owner: add, edit and delete a hotel, then sign out', async ({ page }) => {
  await start(page, { name: 'Olive Owner', role: 'owner' });
  await expect(page).toHaveURL('/owner');
  await expect(page.locator('.row-card')).toContainText('Sample guest, room 1.');
  await page.getByRole('button', { name: 'Add hotel' }).click();
  await expect(page).toHaveURL('/AddHotel');
  const form = sheet(page);
  await expect(form.getByLabel('Hotel name')).toBeFocused();
  await form.getByLabel('Hotel name').fill('Harbour Test Inn');
  await form.getByLabel('Location').fill('Karachi, Pakistan');
  await form.getByLabel('Price per night').fill('90');
  await form.getByLabel('Rooms').fill('2');
  await form.getByLabel('Spa').check();
  await form.getByRole('button', { name: 'Add hotel' }).click();
  await expect(page).toHaveURL('/owner');
  const mine = page.locator('.row-card', { hasText: 'Harbour Test Inn' });
  await expect(mine).toContainText('$90 a night, 2 rooms');

  await mine.getByRole('button', { name: /Edit/ }).click();
  await sheet(page).getByLabel('Price per night').fill('95');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect(mine).toContainText('$95 a night');

  await mine.getByRole('button', { name: /Delete/ }).click();
  await sheet(page).getByRole('button', { name: 'Delete hotel' }).click();
  await expect(mine).toHaveCount(0);

  await page.getByRole('banner').getByRole('link', { name: 'Olive Owner' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Start demo' })).toBeVisible();
});

test('change name, and the guest is kept out of owner pages', async ({ page }) => {
  await start(page);
  await page.goto('/owner');
  await expect(page.getByText('This page is for owner accounts.')).toBeVisible();
  await expect(nav(page, 'Hotels')).toHaveCount(0);
  await page.goto('/EditInfo');
  await page.getByLabel('Username').fill('New Name');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page).toHaveURL('/UserInfo');
  await expect(page.getByRole('banner')).toContainText('New Name');
  await expect(page.getByText('No trips yet')).toBeVisible();
});

test('a name and role chosen before the page has started are kept', async ({ page }) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/_next/static/**/*.js', async (route) => { await held; await route.continue(); });
  await page.goto('/signup', { waitUntil: 'commit' });
  await page.getByLabel('Username').fill('Early Owner');
  await page.getByLabel('Role').selectOption('owner');
  release();
  await page.getByRole('button', { name: 'Start demo' }).click(); // enabled only once the page has started
  await expect(page).toHaveURL('/owner');
});

test('a booking made from a sheet over the trips is in the list at once', async ({ page }) => {
  const book = async (dates) => {
    await sheet(page).getByLabel('Check-in').fill(dates.in);
    await sheet(page).getByLabel('Check-out').fill(dates.out);
    await sheet(page).getByRole('button', { name: 'Reserve' }).click();
    await sheet(page).getByRole('button', { name: /Confirm/ }).click();
    await expect(sheet(page)).toHaveCount(0);
  };
  await start(page);
  await page.goto('/Details?id=2');
  await book(stay());
  await expect(page.locator('.trip')).toHaveCount(1);
  await page.locator('.trip').getByRole('link').click();
  await book(stay(20, 22));
  await expect(page).toHaveURL('/UserInfo');
  await expect(page.locator('.trip')).toHaveCount(2);
});
