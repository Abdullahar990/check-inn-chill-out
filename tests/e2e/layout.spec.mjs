import { expectAccessible, expectLayout, expectLinks, expectTouchTargets, WIDTHS } from '../checks.mjs';
import { LONG_HOTEL, LONG_NAME } from './fake-supabase.mjs';
import { expect, loaded, once, payNow, sheet, start, stay, test } from './fixtures.mjs';

once();
test.use({ dbOptions: { longHotel: true } });

const d = stay();
const trip = async (page, db) => {
  await start(page, { name: LONG_NAME });
  await page.goto(`/Payment?id=100&in=${d.in}&out=${d.out}`);
  await payNow(page);
  await page.goto('/UserInfo');
  await expect(page.locator('.trip')).toBeVisible();
};
const owner = async (page, db) => {
  await start(page, { name: LONG_NAME, role: 'owner' });
  db.hotels.at(-1).name = LONG_HOTEL;
  db.bookings.at(-1).guest_name = LONG_NAME;
  await page.goto('/owner');
  await expect(page.locator('.row-card')).toBeVisible();
};
const press = (name, at = (page) => page) => async (page) => { await at(page).getByRole('button', { name }).first().click(); await expect(sheet(page)).toBeVisible(); };

// Every screen and open sheet: how to get there.
const SCREENS = {
  home: async (page) => { await page.goto('/'); await loaded(page); },
  menu: async (page) => { await page.goto('/'); await loaded(page); await page.getByRole('button', { name: 'Display options' }).click(); },
  'hotel sheet': async (page) => { await page.goto('/Details?id=100'); await expect(sheet(page)).toContainText('total'); },
  'dates sheet': async (page) => { await page.goto('/'); await page.getByRole('button', { name: /^Dates/ }).click(); await sheet(page).getByText('Type the dates instead').click(); },
  'filter sheet': async (page) => { await page.goto('/'); await loaded(page); await page.getByRole('button', { name: 'Filters' }).click(); await expect(sheet(page)).toBeVisible(); },
  'calendar with sold-out days': async (page, db) => {
    for (let i = 0; i < 2; i++) db.book(null, 3, stay(14).in, stay(17).in);
    await page.goto(`/Details?id=3&in=${d.in}&out=${d.out}`);
    await sheet(page).getByRole('button', { name: /dates$/ }).click();
    await expect(sheet(page).locator('.legend')).toBeVisible();
  },
  'no room, with offers': async (page, db) => {
    for (let i = 0; i < 4; i++) db.hold(null, 100, d.in, d.out);
    await page.goto(`/Details?id=100&in=${d.in}&out=${d.out}`);
    await expect(sheet(page).locator('.offers .btn').first()).toBeVisible();
  },
  'review with a problem': async (page, db) => {
    await start(page, { name: LONG_NAME });
    await page.goto(`/Payment?id=100&in=${d.in}&out=${d.out}`);
    db.refuse('price_changed', { total: 1234 });
    await sheet(page).getByRole('button', { name: /^Pay \$/ }).click();
    await expect(sheet(page).getByRole('alert')).toBeVisible();
  },
  booking: async (page) => { await start(page, { name: LONG_NAME }); await page.goto(`/Payment?id=100&in=${d.in}&out=${d.out}`); await payNow(page); },
  'unfinished payment': async (page, db) => {
    await start(page, { name: LONG_NAME });
    db.hold([...db.profiles.keys()][0], 100, d.in, d.out);
    await page.goto('/UserInfo');
    await page.getByRole('link', { name: /Finish payment/ }).click();
    await expect(page.locator('.countdown')).toBeVisible();
  },
  'review sheet': async (page) => { await start(page, { name: LONG_NAME }); await page.goto(`/Payment?id=100&in=${d.in}&out=${d.out}`); await expect(sheet(page)).toContainText('Total'); },
  signup: async (page) => { await page.goto('/signup'); await expect(page.getByLabel('Username')).toBeVisible(); },
  trips: trip,
  'cancel sheet': async (page, db) => { await trip(page, db); await press('Cancel booking')(page); },
  account: async (page) => { await start(page, { name: LONG_NAME }); await page.goto('/EditInfo'); await expect(page.getByLabel('Username')).toBeVisible(); },
  owner,
  'add sheet': async (page, db) => { await owner(page, db); await press('Add hotel')(page); },
  'edit sheet': async (page, db) => { await owner(page, db); await press(/Edit/)(page); },
  'delete sheet': async (page, db) => { await owner(page, db); await press(/Delete/)(page); },
};

for (const [name, open] of Object.entries(SCREENS)) {
  test.describe(() => {
  if (name === 'review with a problem') test.use({ allow: /409/ }); // refused on purpose
  test(`${name}: layout at every width and touch targets`, async ({ page, db }) => {
    await open(page, db);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
      await expectLayout(page);
      if (name !== 'menu' || width === WIDTHS[0]) await expectTouchTargets(page);
    }
  });

  test(`${name}: axe in light and dark`, async ({ page, db }) => {
    await open(page, db);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await expectAccessible(page);
    }
  });
  });
}

test('links and images answer on every page', async ({ page, request }) => {
  await start(page, { role: 'owner' });
  for (const path of ['/', '/signup', '/UserInfo', '/EditInfo', '/owner', '/Details?id=2']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expectLinks(page, request);
    await expect.poll(() => page.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth).length)).toBe(0);
  }
});

test('the city control keeps a gap under the top bar when scrolled', async ({ page }) => {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    await loaded(page);
    for (const y of [0, 0.5, 1]) {
      await page.evaluate((part) => scrollTo({ top: document.getElementById('stays').offsetTop + part * 600, behavior: 'instant' }), y);
      const bar = await page.getByRole('banner').boundingBox();
      const cities = await page.getByRole('group', { name: 'City' }).boundingBox();
      const gap = cities.y - (bar.y + bar.height);
      expect(gap, `${width}px`).toBeGreaterThanOrEqual(10);
    }
  }
});

// The page and its web font arrive late and in pieces, as on a slow connection.
for (const width of [320, 390, 412]) {
  test(`nothing on the first screen moves while the page loads, ${width}px`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium reports layout shifts');
    const later = (ms) => async (route) => { await new Promise((done) => setTimeout(done, ms)); await route.continue(); };
    await page.route('**/*.woff2', later(700));
    await page.route('**/_next/static/**/*.js', later(300));
    await page.addInitScript(() => {
      window.moved = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.moved += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.setViewportSize({ width, height: 823 });
    await page.goto('/');
    await loaded(page);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await page.evaluate(() => window.moved)).toBeLessThan(0.02);
  });
}
