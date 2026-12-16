// Roadmap 18: bitmap fills — fill a rectangle with a library picture, tune the tile, export it.
import { test, expect, type Page } from '@playwright/test';
import { unzipSync, strFromU8 } from 'fflate';

const RED_2X2 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==',
  'base64',
);

async function exportedIndexHtml(page: Page): Promise<string> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const download = await downloadPromise;
  const chunks: Buffer[] = [];
  for await (const c of await download.createReadStream()) chunks.push(c as Buffer);
  return strFromU8(unzipSync(new Uint8Array(Buffer.concat(chunks)))['index.html']);
}

test('fill a rectangle with a library picture and export it', async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto('/');
  await page.getByLabel('Import Image').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: RED_2X2 });
  await expect(page.getByRole('button', { name: '🖼 red', exact: true })).toBeVisible();

  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 200, box.y + 150);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 230);
  await page.mouse.up();

  await page.getByLabel('fill paint').selectOption('bitmap');
  const rect = page.locator('section[aria-label="Stage"] g[data-savig-object] rect').first();
  await expect(rect).toHaveAttribute('fill', /^url\(#savig-grad-.*-fill\)$/);
  const pattern = page.locator('section[aria-label="Stage"] pattern');
  await expect(pattern).toHaveCount(1);
  await expect(pattern.locator('image')).toHaveAttribute('href', /^data:image\/png;base64,/);
  await expect(page.getByLabel('Fill picture', { exact: true })).toHaveValue(/.+/);

  const scale = page.getByLabel('Fill picture scale');
  await scale.fill('4');
  await scale.press('Enter');
  await expect(pattern).toHaveAttribute('patternTransform', 'scale(4)');

  const html = await exportedIndexHtml(page);
  expect(html).toContain('patternUnits="userSpaceOnUse"');
  expect(html).toContain('patternTransform="scale(4)"');

  await page.getByLabel('fill paint').selectOption('solid');
  await expect(pattern).toHaveCount(0);
  await expect(rect).not.toHaveAttribute('fill', /url/);
});
