// The search results and the calendar.
import { expect, loaded, sheet, start, stay, test } from './fixtures.mjs';

const names = (page) => page.locator('.grid .card strong').allTextContents();

test('sort and filters work together, stand in the address and survive a reload', async ({ page }) => {
  await page.goto('/');
  await loaded(page);
  await page.getByLabel('Sort by').selectOption('low');
  expect((await names(page))[0]).toBe('Rive Studio');
  await page.getByRole('button', { name: 'Filters' }).click();
  await sheet(page).getByLabel('Price per night').selectOption('100');
  await sheet(page).getByLabel('Kitchen').check();
  await sheet(page).getByRole('button', { name: 'Show 3 hotels' }).click();
  await expect(page).toHaveURL('/?sort=low&max=100&has=kitchen');
  await expect(page.getByRole('button', { name: 'Filters (2)' })).toBeFocused();
  const shown = ['Rive Studio', 'Trailhead Lodge', 'Canal Kitchen Stay'];
  expect(await names(page)).toEqual(shown);
  await page.reload();
  await loaded(page);
  await expect.poll(() => names(page)).toEqual(shown);
  await page.goto('/?sort=nonsense&max=7&has=casino&city=Atlantis');
  await expect(page.locator('.grid .card')).toHaveCount(8);
});

test('cards show the total, and "1 room left" only when it is true', async ({ page, db }) => {
  const day = (n) => stay(n).in;
  db.book(null, 3, day(1), day(2));
  for (let i = 0; i < 3; i++) db.book(null, 5, day(1), day(2));
  await page.goto('/');
  const card = (name) => page.locator('.grid .card', { hasText: name });
  await expect(card('Rive Studio')).toContainText('$52 for 1 night, 1\u00a0room left');
  await expect(card('Night Pool Hotel')).toContainText('sold out');
  await expect(page.getByText('room left')).toHaveCount(1);
});

test('the calendar works with the keyboard and is read out in full', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'));
  await page.goto('/');
  await loaded(page);
  await page.getByRole('button', { name: /^Dates/ }).click();
  const calendar = sheet(page).getByRole('grid', { name: 'January 2027' });
  const day = (name) => sheet(page).getByRole('button', { name });
  await day('Saturday 16 January 2027, first day').focus();
  for (const [key, where] of [['ArrowRight', 'Sunday 17 January 2027, day you leave'], ['ArrowDown', 'Sunday 24 January 2027'], ['Home', 'Monday 18 January 2027'],
    ['End', 'Sunday 24 January 2027'], ['ArrowUp', 'Sunday 17 January 2027, day you leave'], ['ArrowLeft', 'Saturday 16 January 2027, first day'], ['PageDown', 'Monday 1 February 2027']]) {
    await page.keyboard.press(key);
    await expect(day(where), key).toBeFocused();
  }
  await expect(calendar).toHaveCount(0); // February now
  await page.keyboard.press('Enter');
  await expect(sheet(page).getByRole('status')).toHaveText(/Check-in Mon\s1\sFeb\s2027\. Now choose the day you leave\./);
  await expect(sheet(page).getByRole('button', { name: 'Choose both days' })).toBeDisabled();
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter']) await page.keyboard.press(key);
  await expect(sheet(page).getByRole('status')).toContainText('3\u00a0nights');
  await expect(sheet(page).getByRole('gridcell', { selected: true })).toHaveCount(4);
  await sheet(page).getByRole('button', { name: 'Use these dates' }).click();
  await expect(page.getByRole('button', { name: /^Dates/ })).toContainText('Mon\u00a01 to Thu\u00a04\u00a0Feb');
});

test('sold-out days are marked and cannot start or lie inside a stay, but one can leave on them', async ({ page, db }) => {
  await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'));
  for (let i = 0; i < 2; i++) db.book(null, 3, '2027-01-22', '2027-01-24');
  await page.goto('/Details?id=3&in=2027-01-18&out=2027-01-19');
  await sheet(page).getByRole('button', { name: /Change dates$/ }).click();
  const day = (n) => sheet(page).getByRole('button', { name: new RegExp(`day ${n} January 2027`) });
  await expect(day(22)).toHaveAccessibleName('Friday 22 January 2027, sold out');
  await expect(day(23)).toHaveAttribute('aria-disabled', 'true');
  await expect(day(14)).toHaveAccessibleName('Thursday 14 January 2027, not available');
  await day(22).click({ force: true });
  await expect(page).toHaveURL('/Details?id=3&in=2027-01-18&out=2027-01-19');
  await day(20).click();
  await expect(day(22)).toHaveAttribute('aria-disabled', 'false');
  await day(22).click();
  await expect(page).toHaveURL('/Details?id=3&in=2027-01-20&out=2027-01-22');
  await expect(sheet(page)).toContainText('2 of 2 rooms free');
  await day(20).click();
  await day(25).click(); // over the sold-out nights: a new first day
  await expect(sheet(page).locator('.chosen')).toContainText('Now choose the day you leave.');
});

test('photos: a strip with buttons and a position', async ({ page }) => {
  await page.goto('/Details?id=2');
  const photos = sheet(page).getByRole('group', { name: 'Photos' });
  await expect(photos.getByRole('status')).toHaveText(/^Photo 1 of [45]$/);
  await expect(photos.getByRole('button', { name: 'Previous photo' })).toBeDisabled();
  await photos.getByRole('button', { name: 'Next photo' }).click();
  await expect(photos.getByRole('status')).toHaveText(/^Photo 2 of/);
});

test('a visitor hotel has its one photo and no empty strip', async ({ page, db }) => {
  await start(page, { role: 'owner' });
  await page.goto(`/Details?id=${db.hotels.at(-1).id}`);
  await expect(sheet(page).locator('.sheet-photo')).toHaveCount(1);
  await expect(sheet(page).getByRole('button', { name: 'Next photo' })).toHaveCount(0);
});
