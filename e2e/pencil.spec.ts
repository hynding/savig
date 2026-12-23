import { test, expect } from '@playwright/test';
import { pressFirstShortcut } from './util/keys';

/** Pencil tool (roadmap 16): freehand strokes cleaned up in Straighten / Smooth / Ink mode. */
test('pencil straightens a loop into an oval and keeps drawing', async ({ page }) => {
  await page.goto('/');
  const pencil = page.getByRole('button', { name: 'Pencil', exact: true });
  await pressFirstShortcut(page, 'd', () => expect(pencil).toHaveAttribute('aria-pressed', 'true', { timeout: 1000 }));
  const options = page.getByRole('group', { name: 'Pencil options' });
  await options.getByLabel('Mode').selectOption('straighten');
  await options.getByLabel('Width').fill('4');

  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = 60;
  await page.mouse.move(cx + r, cy);
  await page.mouse.down();
  for (let i = 1; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    await page.mouse.move(cx + Math.cos(a) * r + (i % 3) - 1, cy + Math.sin(a) * r * 0.7);
  }
  await page.mouse.up();

  const objects = page.locator('section[aria-label="Stage"] [data-savig-object]');
  await expect(objects).toHaveCount(1);
  const d = (await objects.first().locator('path').first().getAttribute('d')) ?? (await objects.first().getAttribute('d')) ?? '';
  expect((d.match(/C/g) ?? []).length).toBe(4); // a four-segment Bézier oval
  await expect(pencil).toHaveAttribute('aria-pressed', 'true');

  // A second, open stroke in Ink mode, drawn across the first: the pencil stays active.
  await options.getByLabel('Mode').selectOption('ink');
  await page.mouse.move(cx - 150, cy + 100);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(cx - 150 + i * 15, cy + 100 + (i % 2) * 6);
  await page.mouse.up();
  await expect(objects).toHaveCount(2);

  await page.keyboard.press('ControlOrMeta+z');
  await expect(objects).toHaveCount(1);
});
