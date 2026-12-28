import { expect, loaded, sheet, start, test } from './fixtures.mjs';

// Fixed day and fixed data, so only a change to the interface changes a picture.
const NOW = new Date('2027-01-15T12:00:00Z');

async function shot(page, name) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter((i) => i.getBoundingClientRect().top < innerHeight).map((i) => i.decode().catch(() => {})));
  });
  await expect(page).toHaveScreenshot(`${name}.png`);
}

for (const colorScheme of ['light', 'dark']) {
  test.describe(`@screens ${colorScheme}`, () => {
    test.use({ colorScheme });
    test.beforeEach(async ({ page, db }) => {
      db.now = () => +NOW;
      await page.clock.setFixedTime(NOW);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme });
    });

    test('home, scrolled, menu and hotel sheet', async ({ page }) => {
      await page.goto('/');
      await loaded(page);
      await shot(page, `home-${colorScheme}`);
      await page.evaluate(() => scrollTo({ top: document.getElementById('stays').offsetTop + 300, behavior: 'instant' }));
      await shot(page, `home-scrolled-${colorScheme}`);
      await page.getByRole('button', { name: 'Display options' }).click();
      await shot(page, `menu-${colorScheme}`);
      await page.goto('/Details?id=2&in=2027-01-20&out=2027-01-22');
      await expect(sheet(page)).toContainText('total $160');
      await shot(page, `hotel-sheet-${colorScheme}`);
      await sheet(page).getByRole('button', { name: /dates$/ }).click();
      await sheet(page).locator('.calendar').scrollIntoViewIfNeeded();
      await shot(page, `calendar-${colorScheme}`);
    });

    test('trips and account', async ({ page, db }) => {
      await start(page);
      db.book(db.profiles.keys().next().value, 2, '2027-01-20', '2027-01-22', { payment_status: 'paid', ref: 'ABCDEF000001' });
      await page.goto('/UserInfo');
      await expect(page.locator('.trip')).toBeVisible();
      await shot(page, `trips-${colorScheme}`);
      await page.goto('/Booking?ref=ABCDEF000001');
      await expect(page.getByRole('heading', { name: 'You are booked' })).toBeVisible();
      await shot(page, `booking-${colorScheme}`);
      await page.goto('/Payment?id=3&in=2027-01-20&out=2027-01-22');
      await expect(sheet(page)).toContainText('Test payment.');
      await shot(page, `review-${colorScheme}`);
      await page.goto('/EditInfo');
      await expect(page.getByLabel('Username')).toBeVisible();
      await shot(page, `account-${colorScheme}`);
    });

    test('owner', async ({ page, db }) => {
      await start(page, { name: 'Test Owner', role: 'owner' });
      Object.assign(db.bookings.at(-1), { check_in: '2027-01-18', check_out: '2027-01-20' });
      await page.goto('/owner');
      await expect(page.locator('.row-card')).toBeVisible();
      await shot(page, `owner-${colorScheme}`);
    });
  });
}
