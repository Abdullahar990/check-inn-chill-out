import { expectBlur, expectGlassContrast, expectNoticeClear, expectScrollbars, expectSheetKeyboard, withoutBackdropFilter } from '../checks.mjs';
import { expect, card, loaded, sheet, start, stay, test } from './fixtures.mjs';

const d = stay();

for (const colorScheme of ['light', 'dark']) {
  test(`${colorScheme}: text keeps its contrast on the bars, search, cities and menu`, async ({ page, viewport }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto('/');
    await loaded(page);
    await expectGlassContrast(page, 'header.top');
    await expectGlassContrast(page, 'form.search');
    await expectGlassContrast(page, '.segmented');
    if (viewport.width < 700) await expectGlassContrast(page, 'nav.tabs');
    await page.getByRole('button', { name: 'Display options' }).click();
    await expectGlassContrast(page, '.menu');
  });

  // One test per sheet: they run at the same time, and a slow machine never has to do them all in one go.
  const signedIn = async (page) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await start(page, { role: 'owner' });
  };

  test(`${colorScheme}: text keeps its contrast on the hotel sheet`, async ({ page }) => {
    await signedIn(page);
    await page.goto(`/Details?id=2&in=${d.in}&out=${d.out}`);
    await expect(sheet(page)).toContainText('total');
    await expectGlassContrast(page, 'dialog.sheet');
  });

  test(`${colorScheme}: text keeps its contrast on the confirm step and the toast`, async ({ page }) => {
    // Keep the toast up while it is measured.
    await page.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 3200 ? 0 : later(f, ms, ...a)); });
    await signedIn(page);
    await page.goto(`/Payment?id=2&in=${d.in}&out=${d.out}`);
    await expect(sheet(page)).toContainText('Simulated payment');
    await expectGlassContrast(page, 'dialog.sheet');
    await sheet(page).getByRole('button', { name: /Confirm/ }).click();
    await expect(page.locator('.toast')).toHaveText('Booked. It is in your trips.'); // the hidden toast still counts as visible
    await expectGlassContrast(page, '.toast');
  });

  for (const [name, opener, path] of [['add hotel', 'Add hotel', '/owner'], ['edit hotel', /Edit/, '/owner'], ['delete hotel', /Delete/, '/owner'], ['cancel booking', 'Cancel booking', '/UserInfo']]) {
    test(`${colorScheme}: text keeps its contrast on the ${name} sheet`, async ({ page, db }) => {
      await signedIn(page);
      if (path === '/UserInfo') db.book([...db.profiles.keys()][0], 2, d.in, d.out);
      await page.goto(path);
      await page.getByRole('button', { name: opener }).first().click();
      await expect(sheet(page)).toBeVisible();
      await expectGlassContrast(page, 'dialog.sheet');
    });
  }
}

// Every sheet: its path, and the button that opens it.
const SHEETS = {
  'hotel sheet': [`/Details?id=2&in=${d.in}&out=${d.out}`],
  'confirm sheet': [`/Payment?id=2&in=${d.in}&out=${d.out}`],
  'add sheet': ['/owner', 'Add hotel'],
  'edit sheet': ['/owner', /Edit/],
  'delete sheet': ['/owner', /Delete/],
  'cancel sheet': ['/UserInfo', 'Cancel booking'],
};
const openSheetAt = async (page, db, [path, opener]) => {
  if (path === '/UserInfo') db.book([...db.profiles.keys()][0], 2, d.in, d.out);
  await page.goto(path);
  if (opener) await page.getByRole('button', { name: opener }).first().click();
  await expect(sheet(page)).toBeVisible();
};

for (const colorScheme of ['light', 'dark']) {
  test(`${colorScheme}: the glass still blurs when the lens cannot draw`, async ({ page, db, viewport }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 3200 ? 0 : later(f, ms, ...a)); });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await start(page, { role: 'owner' });
    await page.goto('/');
    await loaded(page);
    await expectBlur(page, 'header.top');
    await expectBlur(page, 'form.search');
    await expectBlur(page, '.segmented');
    if (viewport.width < 700) await expectBlur(page, 'nav.tabs');
    await page.getByRole('button', { name: 'Display options' }).click();
    await expectBlur(page, '.menu');
    for (const how of Object.values(SHEETS)) {
      await openSheetAt(page, db, how);
      await expectBlur(page, 'dialog.sheet');
    }
    await page.goto(`/Payment?id=3&in=${d.in}&out=${d.out}`);
    await sheet(page).getByRole('button', { name: /Confirm/ }).click();
    await expect(page.locator('.toast')).toHaveText('Booked. It is in your trips.');
    await expectBlur(page, '.toast');
  });
}

test('no raw scrollbars on any page or sheet, and sheets stay below the demo notice', async ({ page, db, viewport }) => {
  test.skip(viewport.width < 700, 'sets its own widths');
  await start(page, { role: 'owner' });
  db.book([...db.profiles.keys()][0], 2, d.in, d.out);
  for (const [width, height] of [[390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height });
    for (const path of ['/', '/signup', '/UserInfo', '/EditInfo', '/owner']) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expectScrollbars(page);
    }
    for (const how of Object.values(SHEETS)) {
      await openSheetAt(page, db, how);
      await expectScrollbars(page);
      await expectNoticeClear(page);
    }
  }
});

test('keyboard: hotel sheet holds focus, Esc returns it', async ({ page }) => {
  await page.goto('/');
  await loaded(page);
  await expectSheetKeyboard(page, card(page, 'Paulista Rooms'), sheet(page));
});

test('keyboard: owner sheets hold focus, Esc returns it', async ({ page }) => {
  await start(page, { role: 'owner' });
  for (const name of ['Add hotel', /Edit/, /Delete/]) await expectSheetKeyboard(page, page.getByRole('button', { name }), sheet(page));
});

test('keyboard: the menu takes focus and Esc gives it back', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Display options' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('switch', { name: 'Dark appearance' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await expect(page.getByRole('switch')).toBeHidden();
});

test('a focus ring shows on the close button for the keyboard, not for a pointer', async ({ page }) => {
  await page.goto('/');
  await loaded(page);
  const close = sheet(page).getByRole('button', { name: 'Close' });
  const ringed = () => close.evaluate((el) => el === document.activeElement && el.matches(':focus-visible'));
  const title = sheet(page).getByRole('heading', { name: 'Paulista Rooms' });
  await card(page, 'Paulista Rooms').click();
  await expect(title).toBeFocused();
  expect(await ringed()).toBe(false);
  await close.click();
  await expect(sheet(page)).toBeHidden();
  await card(page, 'Paulista Rooms').focus();
  await page.keyboard.press('Enter');
  await expect(title).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  expect(await ringed()).toBe(true);
});

test('the theme switch is remembered and applied before the page is drawn', async ({ page }) => {
  await page.addInitScript(() => {
    new MutationObserver((_, watcher) => {
      if (!document.body) return;
      window.themeAtFirstPaint = document.documentElement.dataset.theme;
      watcher.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Display options' }).click();
  await page.getByRole('switch', { name: 'Dark appearance' }).check();
  await page.reload();
  expect(await page.evaluate(() => window.themeAtFirstPaint)).toBe('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

// The whole booking, with a preference switched on.
async function book(page) {
  await start(page);
  await page.goto('/');
  await loaded(page);
  await card(page, 'Paulista Rooms').click();
  await sheet(page).getByRole('button', { name: 'Reserve' }).click();
  await sheet(page).getByRole('button', { name: /Confirm/ }).click();
  await expect(page).toHaveURL('/UserInfo');
  await expect(page.locator('.trip')).toContainText('Confirmed');
}
const solid = (page) => page.getByRole('banner').evaluate((el) => {
  const s = getComputedStyle(el);
  return s.backdropFilter === 'none' || s.webkitBackdropFilter === 'none';
});

test('reduced motion: nothing animates and booking works', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await book(page);
  expect(await page.getByRole('banner').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.01);
});

test('more contrast: solid bars and booking works', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await book(page);
  expect(await solid(page)).toBe(true);
});

test('forced colours: controls are outlined and booking works', async ({ page, browserName }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await book(page);
  // WebKit has no forced-colours mode to switch on; the booking above still runs there.
  if (browserName === 'webkit') return;
  expect(await page.getByRole('banner').evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
});

test('reduced transparency: solid bars, no lens, booking works', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can emulate this preference');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  await book(page);
  expect(await solid(page)).toBe(true);
  await expect(page.locator('body > svg filter')).toHaveCount(0);
});

test('no backdrop-filter: solid bars and booking works', async ({ page }) => {
  await withoutBackdropFilter(page);
  await book(page);
  expect(await solid(page)).toBe(true);
});
