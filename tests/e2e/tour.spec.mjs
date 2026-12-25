// Every screen and state as pictures, to be looked at: TOUR=folder npx playwright test tour --project=chromium-1440
import { LONG_HOTEL, LONG_NAME } from './fake-supabase.mjs';
import { expect, loaded, sheet, start, test } from './fixtures.mjs';

const SIZES = [[320, 640], [390, 844], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]];
// Scrollbars are shown, as a visitor sees them.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] }, timezoneId: 'UTC', locale: 'en-GB',
  deviceScaleFactor: 1, allow: /Failed to load resource|http|ERR_FAILED|AuthRetryableFetchError|Failed to fetch/i });
test.describe.configure({ timeout: 240_000 });

const settle = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await Promise.all([...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })
    .map((i) => i.decode().catch(() => {})));
  await Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {})));
});

// One picture per size and theme: a page at its top, one screen down and at its bottom; a sheet at its top and end.
async function shoot(page, state, only) {
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme });
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const save = async (name) => {
        await settle(page);
        await page.screenshot({ path: `${process.env.TOUR}/${name}__${width}-${theme}.png` });
      };
      // Settle first: the sheet, its rows and its scroll height change with the size.
      await settle(page);
      const open = await page.locator('dialog[open]').count();
      const scroll = (to) => page.evaluate(([inSheet, to]) => {
        const el = inSheet ? document.querySelector('dialog[open] .sheet-scroll') ?? document.querySelector('dialog[open]') : document.scrollingElement;
        const most = el.scrollHeight - el.clientHeight;
        el.scrollTo({ top: to === 'end' ? most : Math.min(to, most), behavior: 'instant' });
        return most;
      }, [open, to]);
      if (only === 'results') await page.evaluate(() => document.getElementById('stays').scrollIntoView({ behavior: 'instant' }));
      const most = only === 'results' ? 0 : await scroll(0);
      await save(state);
      if (!only && most > 4) {
        if (!open && most > 200) { await scroll(Math.round(height * .8)); await save(`${state}-scrolled`); }
        await scroll('end');
        await save(`${state}-end`);
        await scroll(0);
      }
    }
  }
}

const NOW = '2027-01-15T09:00:00Z';
const IN = '2027-01-20', OUT = '2027-01-22';
const dates = `in=${IN}&out=${OUT}`;
const go = async (page, path, wait) => { await page.goto(path); if (wait) await expect(page.locator(wait).first()).toBeVisible(); };
const inSheet = async (page, path, text) => { await page.goto(path); await expect(sheet(page)).toContainText(text); };
const hold = (page, match) => page.route(match, () => {});
const keepToast = (page) => page.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 3200 ? 0 : later(f, ms, ...a)); });
const press = (page, name) => page.getByRole('button', { name }).first().click();
const me = (db) => [...db.profiles.keys()].at(-1);
const guest = async (page, name = 'Test Guest') => start(page, { name });
const owner = async (page, db, name = 'Test Owner') => {
  await start(page, { name, role: 'owner' });
  Object.assign(db.bookings.at(-1), { check_in: '2027-01-18', check_out: '2027-01-20' });
};
const trips = async (page, db, name, hotels = [2]) => {
  await guest(page, name);
  hotels.forEach((id, i) => db.book(me(db), id, `2027-01-${20 + i * 2}`, `2027-01-${22 + i * 2}`));
  if (hotels.length > 1) db.bookings.at(-1).status = 'cancelled';
  await go(page, '/UserInfo', '.trip');
};
const ownerPage = async (page, db) => { await owner(page, db); await go(page, '/owner', '.row-card'); };
const long = (db) => { db.hotels.at(-1).name = LONG_HOTEL; db.hotels.at(-1).location = `${'Llanfairpwllgwyngyll'.repeat(3)}, Wales`; db.bookings.at(-1).guest_name = LONG_NAME; };

const STATES = {
  'home': (page) => go(page, '/', '.grid .card'),
  'home-owner': async (page, db) => { await owner(page, db); await go(page, '/', '.grid .card'); },
  'home-city': async (page) => { await go(page, '/', '.grid .card'); await press(page, 'Cape Town'); },
  'home-category': (page) => go(page, '/home/beach', '.grid .card'),
  'home-none': (page) => go(page, '/home/beach?q=zzzz', '.note'),
  'home-bad-dates': async (page) => { await go(page, '/', '.grid .card'); await page.getByRole('search').getByLabel('Check-out').fill('2027-01-01'); },
  'home-loading': async (page) => { await hold(page, /rest\/v1\/hotels/); await go(page, '/', '.skeleton'); },
  'home-error': async (page, db) => { db.fail(/rest\/hotels/, 400); await go(page, '/', '.note'); },
  'home-asleep': async (page, db) => { db.fail(/rest\//, 'abort'); await go(page, '/', '.grid .card'); },
  'menu': async (page) => { await go(page, '/', '.grid .card'); await press(page, 'Display options'); },
  'sheet-hotel': (page) => inSheet(page, `/Details?id=4&${dates}`, 'total'),
  'sheet-bad-dates': async (page) => { await inSheet(page, `/Details?id=2&${dates}`, 'total'); await sheet(page).getByLabel('Check-out').fill('2027-01-01'); },
  'sheet-full': async (page, db) => { db.book(null, 3, IN, OUT); db.book(null, 3, IN, OUT); await inSheet(page, `/Details?id=3&${dates}`, '0 of 2'); },
  'sheet-asleep': async (page, db) => { db.fail(/rest\//, 'abort'); await inSheet(page, `/Details?id=2&${dates}`, 'Booking is off'); },
  'sheet-loading': async (page) => { await hold(page, /rest\/v1\/hotels/); await inSheet(page, '/Details?id=2', 'Loading hotel'); },
  'sheet-error': async (page, db) => { db.fail(/rest\/hotels/, 400); await inSheet(page, '/Details?id=2', 'could not be loaded'); },
  'sheet-notfound': (page) => inSheet(page, '/Details?id=999', 'not found'),
  'confirm': async (page) => { await guest(page); await inSheet(page, `/Payment?id=4&${dates}`, 'Simulated'); },
  'confirm-error': async (page, db) => { await guest(page); await inSheet(page, `/Payment?id=3&${dates}`, 'Simulated'); db.book(null, 3, IN, OUT); db.book(null, 3, IN, OUT); await press(page, /^Confirm/); await expect(sheet(page).getByRole('alert')).toBeVisible(); },
  'confirm-invalid': async (page) => { await guest(page); await inSheet(page, '/Payment?id=2&in=2020-01-01&out=2020-01-02', 'Choose a stay'); },
  'confirm-asleep': async (page, db) => { await guest(page); db.fail(/rest\/hotels/, 503); await inSheet(page, `/Payment?id=2&${dates}`, 'Booking is off'); },
  'toast': async (page) => { await keepToast(page); await guest(page); await inSheet(page, `/Payment?id=2&${dates}`, 'Simulated'); await press(page, /^Confirm/); await expect(page.locator('.trip')).toBeVisible(); },
  'trips': (page, db) => trips(page, db),
  'trips-many': (page, db) => trips(page, db, 'Test Guest', [4, 2, 3]),
  'trips-none': async (page) => { await guest(page); await go(page, '/UserInfo', '.note'); },
  'trips-loading': async (page) => { await guest(page); await hold(page, /rest\/v1\/bookings/); await go(page, '/UserInfo', '.skeleton'); },
  'trips-error': async (page, db) => { await guest(page); db.fail(/rest\/bookings/, 400); await go(page, '/UserInfo', '.note'); },
  'trips-asleep': async (page, db) => { await guest(page); db.fail(/rest\/bookings/, 503); await go(page, '/UserInfo', '.note'); },
  'cancel-sheet': async (page, db) => { await trips(page, db); await press(page, 'Cancel booking'); },
  'account': async (page) => { await guest(page); await go(page, '/EditInfo', '.panel'); },
  'account-owner-error': async (page, db) => { await owner(page, db); await go(page, '/EditInfo', '.panel'); await page.getByLabel('Username').fill('  a '); await press(page, 'Save name'); },
  'account-lost': async (page, db) => { await guest(page); db.fail(/rest\/profiles/, 400); await go(page, '/EditInfo', '.note'); },
  'signup': async (page) => { await go(page, '/signup', '.panel'); await expect(page.getByRole('button', { name: 'Start demo' })).toBeEnabled(); },
  'signup-error': async (page, db) => { db.fail(/rpc\/create_profile/, 400); await go(page, '/signup', '.panel'); await page.getByLabel('Username').fill('Ada'); await press(page, 'Start demo'); await expect(page.locator('.note')).toBeVisible(); },
  'signup-again': async (page) => { await guest(page); await go(page, '/signup', '.panel'); },
  'owner': ownerPage,
  'owner-guest': async (page) => { await guest(page); await go(page, '/owner', '.note'); },
  'owner-none': async (page, db) => { await owner(page, db); db.hotels.pop(); db.bookings.pop(); await go(page, '/owner', '.note'); },
  'owner-loading': async (page, db) => { await owner(page, db); await hold(page, /rest\/v1\/hotels/); await go(page, '/owner', '.skeleton'); },
  'owner-error': async (page, db) => { await owner(page, db); db.fail(/rest\/hotels/, 400); await go(page, '/owner', '.note'); },
  'add-sheet': async (page, db) => { await ownerPage(page, db); await press(page, 'Add hotel'); await expect(sheet(page)).toBeVisible(); },
  'add-sheet-error': async (page, db) => {
    await ownerPage(page, db); await press(page, 'Add hotel');
    await sheet(page).getByLabel('Hotel name').fill('Harbour Inn'); await sheet(page).getByLabel('Location').fill('Karachi, Pakistan');
    await sheet(page).getByLabel('Price per night').fill('90'); await sheet(page).getByLabel('Rooms').fill('2');
    db.fail(/rest\/hotels/, 400); await sheet(page).getByRole('button', { name: 'Add hotel' }).click(); await expect(sheet(page).getByRole('alert')).toBeVisible();
  },
  'edit-sheet': async (page, db) => { await ownerPage(page, db); await press(page, /^Edit/); },
  'delete-sheet': async (page, db) => { await ownerPage(page, db); await press(page, /^Delete/); },
  'not-found': (page) => go(page, '/nothing-here'),
};

const LONG = {
  'long-home': async (page, db) => { await owner(page, db, LONG_NAME); long(db); db.hotels.at(-1).price_usd = 10000; await go(page, '/', '.grid .card'); await page.locator('.grid .card').last().scrollIntoViewIfNeeded(); },
  'long-sheet': async (page, db) => { await owner(page, db, LONG_NAME); long(db); await inSheet(page, `/Details?id=${db.hotels.at(-1).id}&${dates}`, 'total'); },
  'long-confirm': async (page, db) => { await owner(page, db, LONG_NAME); long(db); await inSheet(page, `/Payment?id=${db.hotels.at(-1).id}&${dates}`, 'Simulated'); },
  'long-trips': async (page, db) => { await owner(page, db, LONG_NAME); long(db); db.book(me(db), db.hotels.at(-1).id, IN, OUT); await go(page, '/UserInfo', '.trip'); },
  'long-account': async (page) => { await guest(page, LONG_NAME); await go(page, '/EditInfo', '.panel'); },
  'long-owner': async (page, db) => { await owner(page, db, LONG_NAME); long(db); await go(page, '/owner', '.row-card'); },
  'long-delete': async (page, db) => { await owner(page, db, LONG_NAME); long(db); await go(page, '/owner', '.row-card'); await press(page, /^Delete/); },
};

// The rest of the home page is the same as in `home`.
const ONLY = { 'home-city': 'results', 'home-category': 'results', 'home-none': 'results', 'home-loading': 'results', 'home-error': 'results',
  'home-asleep': 'results', 'home-bad-dates': 'top', menu: 'top' };

for (const [state, open] of Object.entries({ ...STATES, ...LONG })) {
  test(state, async ({ page, db }) => {
    await page.clock.setFixedTime(new Date(NOW));
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, db);
    await shoot(page, state, ONLY[state]);
  });
}
