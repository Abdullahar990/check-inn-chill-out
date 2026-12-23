import { expect, card, loaded, sheet, start, stay, test } from './fixtures.mjs';

test('a hotel link opens directly; Close leaves the sheet', async ({ page }) => {
  const d = stay();
  await page.goto(`/Details?id=2&in=${d.in}&out=${d.out}`);
  await expect(sheet(page).getByRole('heading', { name: 'Paulista Rooms' })).toBeVisible();
  await expect(sheet(page).getByLabel('Check-in')).toHaveValue(d.in);
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page).toHaveURL('/');
});

test('Back and Esc close a sheet opened from the list, without leaving or scrolling', async ({ page }) => {
  await page.goto('/');
  await loaded(page);
  await card(page, 'Rive Studio').scrollIntoViewIfNeeded();
  for (const leave of [() => page.goBack(), () => page.keyboard.press('Escape')]) {
    await card(page, 'Rive Studio').click();
    await expect(sheet(page)).toBeVisible();
    const at = await page.evaluate(() => scrollY);
    await leave();
    await expect(sheet(page)).toBeHidden();
    await expect(page).toHaveURL('/');
    expect(Math.abs((await page.evaluate(() => scrollY)) - at)).toBeLessThan(2);
  }
});

test('changed dates are in the URL, and /Payment has a way back', async ({ page }) => {
  const d = stay();
  await start(page);
  await page.goto(`/Payment?id=2&in=${d.in}&out=${d.out}`);
  await expect(sheet(page)).toContainText('Total');
  await sheet(page).getByRole('button', { name: 'Change dates' }).click();
  await expect(page).toHaveURL(`/Details?id=2&in=${d.in}&out=${d.out}`);
  const later = stay(20, 23);
  await sheet(page).getByLabel('Check-in').fill(later.in);
  await sheet(page).getByLabel('Check-out').fill(later.out);
  await expect(page).toHaveURL(`/Details?id=2&in=${later.in}&out=${later.out}`);
  await sheet(page).getByRole('button', { name: 'Reserve' }).click();
  await page.goBack();
  await expect(sheet(page).getByRole('button', { name: 'Reserve' })).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Reserve' }).click();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
  await expect(page).toHaveURL('/');
});

test('/Payment and /AddHotel without an account go to sign up and keep the way back', async ({ page }) => {
  const d = stay();
  await page.goto(`/Payment?id=2&in=${d.in}&out=${d.out}`);
  await expect(page).toHaveURL(`/signup?next=${encodeURIComponent(`/Payment?id=2&in=${d.in}&out=${d.out}`)}`);
  await page.goto('/AddHotel');
  await expect(page).toHaveURL('/signup?next=%2FAddHotel');
});

test('category pages, the type filter, /home and /login', async ({ page }) => {
  await page.goto('/home/beach');
  await expect(page.locator('.grid .card')).toHaveCount(1);
  await expect(page.locator('.grid .card')).toContainText('Atlantic Shore Inn');
  await page.getByRole('link', { name: /Type: Beaches/ }).click();
  await expect(page.locator('.grid .card')).toHaveCount(8);
  await page.getByRole('button', { name: 'Display options' }).click();
  await page.getByLabel('Type of stay').selectOption('pool');
  await expect(page).toHaveURL('/home/pool');
  await expect(page.locator('.grid .card')).toContainText('Night Pool Hotel');
  await page.goto('/home');
  await expect(page.locator('.grid .card')).toHaveCount(8);
  await page.goto('/login');
  await expect(page).toHaveURL('/signup');
});

test('unknown hotel, malformed id and bad dates say so', async ({ page }) => {
  for (const id of ['999999', 'abc']) {
    await page.goto(`/Details?id=${id}`);
    await expect(sheet(page).getByRole('heading', { name: 'Hotel not found' })).toBeVisible();
  }
  await sheet(page).getByRole('button', { name: 'Back to hotels' }).click();
  await expect(page).toHaveURL('/');
  await start(page);
  await page.goto('/Payment?id=2&in=2020-01-01&out=2020-01-02');
  await expect(sheet(page).getByRole('alert')).toHaveText('Choose a stay of 1 to 14 nights, starting today or later.');
  await expect(sheet(page).getByRole('button', { name: /Confirm/ })).toHaveCount(0);
  await page.goto('/Details?id=2&in=nonsense&out=2020-02-31');
  await expect(sheet(page)).toContainText('1 night, total $80');
});

for (const next of ['//example.com', 'https://example.com/', '/\\example.com', '/.//example.com']) {
  test(`sign up never leaves the site for next=${next}`, async ({ page }) => {
    await start(page, { next });
    await expect(page).toHaveURL('/');
  });
}
