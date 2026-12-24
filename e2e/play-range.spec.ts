/** Loop playback range and timeline frame thumbnails (roadmap 19). */
import { expect, test, type Page } from '@playwright/test';
import { pressFirstShortcut } from './util/keys';

async function drawRect(page: Page, x: number) {
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + x, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + x + 50, box.y + 150);
  await page.mouse.up();
}

test('Play loops inside the range, and its ends drag on the ruler', async ({ page }) => {
  await page.goto('/');
  await drawRect(page, 150);
  // A key at 2 s makes a 2 s timeline.
  const ruler = page.getByTestId('timeline-ruler');
  await ruler.click({ position: { x: 200, y: 10 } });
  const x = page.getByLabel('x', { exact: true });
  await x.fill('400');
  await x.press('Enter');

  await page.getByRole('button', { name: 'Range', exact: true }).click();
  await expect(page.getByLabel('Range start frame')).toHaveValue('1');
  await page.getByLabel('Range start frame').fill('31');
  await page.getByLabel('Range end frame').fill('45');
  const band = (await page.getByTestId('play-range').boundingBox())!;
  expect(band.width).toBeGreaterThan(40);

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const playhead = page.getByTestId('playhead');
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(100);
    const p = (await playhead.boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(band.x - 2);
    expect(p.x).toBeLessThanOrEqual(band.x + band.width + 2);
  }
  // Still playing after more than the range's 0.5 s: it looped instead of stopping.
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  // Drag the end marker 30 px right: about 9 more frames.
  const end = (await page.getByTestId('play-range-end').boundingBox())!;
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2 + 30, end.y + end.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Number(await page.getByLabel('Range end frame').inputValue())).toBeGreaterThan(50);

  await page.getByRole('button', { name: 'Range', exact: true }).click();
  await expect(page.getByTestId('play-range')).toHaveCount(0);
});

test('frame thumbnails show each frame-by-frame drawing in its cell', async ({ page }) => {
  await page.goto('/');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await pressFirstShortcut(page, 'Control+k', () => expect(palette).toBeVisible({ timeout: 1000 }));
  await palette.getByLabel('Command search').fill('new frame-by-frame layer');
  await palette.getByLabel('Command search').press('Enter');
  await expect(palette).toBeHidden();
  await drawRect(page, 100);
  for (let i = 0; i < 10; i++) await page.keyboard.press('F5');

  const thumbs = page.locator('[data-testid^="frame-thumb-"]');
  await expect(thumbs).toHaveCount(0);
  await page.getByRole('button', { name: 'Thumbs', exact: true }).click();
  await expect(thumbs).toHaveCount(1);
  await expect(thumbs.first()).toHaveAttribute('src', /^data:image\/svg\+xml/);
});
