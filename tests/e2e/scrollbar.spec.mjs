// With scrollbars that take room, as on Windows. Its own file, because it needs its own browser.
import { expect, loaded, once, test } from './fixtures.mjs';

once();
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('the bar does not jump sideways between a long page and a short one', async ({ page }) => {
  // A styled scrollbar is never an overlay one. The page is laid out again, or an unscrolled page keeps no room for it.
  const bar = async () => {
    await page.addStyleTag({ content: '::-webkit-scrollbar { width: 15px }' });
    await page.evaluate(() => {
      const root = document.documentElement;
      root.style.display = 'none';
      void root.offsetWidth;
      root.style.display = '';
    });
    return page.getByRole('banner').boundingBox();
  };
  await page.goto('/');
  await loaded(page);
  const long = await bar();
  await page.goto('/signup');
  await expect(page.locator('.panel')).toBeVisible();
  expect((await bar()).x).toBe(long.x);
});
