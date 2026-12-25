// Faults that were found by looking at the screens (ui-bugs/checkinn.md).
import { expect, loaded, once, sheet, start, stay, test } from './fixtures.mjs';

once();

const d = stay();
const box = (locator) => locator.first().boundingBox();
const lines = (locator) => locator.first().evaluate((el) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
});

const edges = async (locator) => { const b = await box(locator); return [Math.round(b.x), Math.round(b.x + b.width)]; };

test('the bar, heading and cards share their left and right edges', async ({ page, db }) => {
  await start(page, { role: 'owner' });
  db.book([...db.profiles.keys()][0], 2, d.in, d.out);
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, ...parts] of [['/', 'form.search', '.grid:not([role=status])'], ['/UserInfo', 'h1', '.row-card'], ['/owner', 'h1', '.row-card']]) {
      await page.goto(path);
      await expect(page.locator(parts.at(-1))).toBeVisible();
      const bar = await edges(page.getByRole('banner'));
      for (const part of parts) expect(await edges(page.locator(part)), `${path} ${part} at ${width}px`).toEqual(bar);
    }
    // Forms keep a narrow column, centred under the bar.
    for (const path of ['/EditInfo', '/signup']) {
      await page.goto(path);
      const bar = await edges(page.getByRole('banner'));
      const panel = await edges(page.locator('.panel'));
      expect((await edges(page.locator('h1')))[0], `${path} at ${width}px`).toBe(panel[0]);
      expect(Math.abs(panel[0] - bar[0] - (bar[1] - panel[1])), `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
});

test.describe('a page that does not exist', () => {
  test.use({ allow: /404|Failed to load resource/ });
  test('keeps the app look, offers a way home and does not scroll', async ({ page }) => {
    await page.goto('/nothing-here');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'Back to hotels' })).toHaveClass(/btn/);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
    await expect(page.locator('[aria-current]')).toHaveCount(0); // no section claims this page
  });
});

test('trips and hotels load as full-width rows, the home grid as full rows', async ({ page }) => {
  await start(page, { role: 'owner' });
  await page.route(/rest\/v1\/(bookings|hotels)/, () => {});
  for (const path of ['/UserInfo', '/owner']) {
    await page.goto(path);
    // In one step and repeated: the server's placeholders are replaced once when the page starts.
    await expect.poll(() => page.evaluate(() => {
      const [row, h1] = ['.skeleton', 'h1'].map((e) => document.querySelector(e)?.getBoundingClientRect().width);
      return Math.abs(row - h1);
    }), path).toBeLessThan(1);
  }
  await page.goto('/');
  await expect(page.locator('.skeleton')).toHaveCount(12); // fills 1, 2, 3 and 4 columns
});

test('at 320px the dates stay whole and the confirm button breaks before the brackets', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await start(page);
  await page.goto(`/Payment?id=2&in=${d.in}&out=${d.out}`);
  const dates = sheet(page).locator('.summary dd');
  await expect(dates).toHaveCount(4);
  for (const i of [0, 1]) expect(await lines(dates.nth(i))).toBe(1);
  await expect(sheet(page).getByRole('button', { name: /Confirm/ })).toHaveCSS('text-wrap-style', 'balance');
  // A wider font than this machine's, as on Linux or Android: the dates stay inside their box.
  await page.addStyleTag({ content: '* { font-family: Verdana, sans-serif !important }' });
  const summary = await box(sheet(page).locator('.summary'));
  expect((await box(sheet(page).getByRole('button', { name: /Confirm/ }))).x).toBeCloseTo(summary.x, 0);
  for (const i of [0, 1]) {
    // The text itself: a column that is too narrow lets it spill out of its own box.
    const right = await dates.nth(i).evaluate((el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect().right; });
    expect(right).toBeLessThanOrEqual(summary.x + summary.width - 8);
  }
});

test('the address pin stays beside a long address', async ({ page, db }) => {
  db.hotels[0].location = `${'Llanfairpwllgwyngyll'.repeat(3)}, Wales`;
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/Details?id=1');
  const address = sheet(page).locator('.sheet-copy p').first();
  await expect(address).toContainText('Wales');
  const pin = await box(address.locator('svg'));
  const top = (await box(address)).y;
  expect(pin.y - top).toBeLessThan(10);
  expect(await address.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el.lastChild);
    return range.getClientRects()[0].top - el.getBoundingClientRect().top;
  })).toBeLessThan(10);
});

test('the trip title sits as close to its details as the other lines do', async ({ page, db }) => {
  await start(page);
  db.book([...db.profiles.keys()][0], 2, d.in, d.out);
  await page.goto('/UserInfo');
  const title = await box(page.locator('.trip h2'));
  const place = await box(page.locator('.trip .place'));
  expect(place.y - (title.y + title.height)).toBeLessThanOrEqual(12);
  expect((await box(page.locator('.trip h2 a'))).height).toBeGreaterThanOrEqual(44);
  expect(title.height).toBeLessThan(40);
});

test('a single filtered hotel gets a wide row', async ({ page }) => {
  for (const width of [768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/home/beach');
    await loaded(page);
    expect((await box(page.locator('.grid .card'))).width, `${width}px`).toBeCloseTo((await box(page.locator('.grid'))).width, 0);
  }
});

test('the buttons of a message stay centred when they wrap, and a form error stays on one row', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await start(page);
  await page.goto('/owner');
  const note = await box(page.locator('.note'));
  for (const name of ['Back to hotels', 'Your trips']) {
    const link = await box(page.locator('.note').getByRole('link', { name }));
    expect(link.x + link.width / 2, name).toBeCloseTo(note.x + note.width / 2, 0);
  }
  await page.goto('/EditInfo');
  await page.getByLabel('Username').fill('  a ');
  await page.getByRole('button', { name: 'Save name' }).click();
  expect((await box(page.locator('.panel .note > .icon'))).x).toBeLessThan((await box(page.locator('.panel .note > div'))).x);
});

// These two cut the connection on purpose.
test.describe('with requests failing', () => {
  test.use({ allow: /Failed to load resource|NetworkError|access control|Cross-Origin Request Blocked/i });

  test('a sleeping database is reported once on the hotel sheet', async ({ page, db }) => {
    db.fail(/rest\//, 'abort');
    await page.goto('/Details?id=2');
    await expect(sheet(page).getByText('Booking is off.')).toHaveCount(1);
  });

  test('the icon of a message sits above its text, and the owner page offers buttons', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await start(page);
    await page.goto('/owner');
    await expect(page.getByRole('link', { name: 'Back to hotels' })).toHaveClass(/btn/);
    await page.route(/rest\/v1\/bookings/, (route) => route.abort());
    await page.goto('/UserInfo');
    const icon = await box(page.locator('.note > .icon'));
    expect((await box(page.locator('.note p'))).y).toBeGreaterThanOrEqual(icon.y + icon.height);
  });
});
