import { expect, loaded, once, test } from './fixtures.mjs';

once();

// The headline sits on a photo, not on glass: its shade must carry white text at every width.
test('white hero text reads at 4.5:1 over the photo', async ({ page }) => {
  for (const [width, height] of [[320, 700], [390, 844], [768, 900], [1024, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await loaded(page);
    await page.locator('.hero img').evaluate((img) => img.decode());
    const boxes = await page.evaluate(() => [...document.querySelectorAll('.hero h1, .hero .wrap > p:not(.hero-error)')].flatMap((e) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      return [...range.getClientRects()].map((r) => [r.x, r.y, r.width, r.height]);
    }));
    await page.addStyleTag({ content: '.hero h1, .hero p { color: transparent !important }' });
    const png = (await page.screenshot({ scale: 'css' })).toString('base64');
    const worst = await page.evaluate(async ({ png, boxes }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const linear = (v) => ((v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      return Math.min(...boxes.map(([x, y, w, h]) => {
        const d = ctx.getImageData(x, y, w, h).data, ratios = [];
        for (let i = 0; i < d.length; i += 4) ratios.push(1.05 / (.2126 * linear(d[i]) + .7152 * linear(d[i + 1]) + .0722 * linear(d[i + 2]) + .05));
        return ratios.sort((a, b) => a - b)[Math.floor(ratios.length * .02)];
      }));
    }, { png, boxes });
    expect(worst, `${width}px`).toBeGreaterThanOrEqual(4.5);
  }
});
