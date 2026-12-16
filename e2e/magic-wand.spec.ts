// Roadmap 18: Magic Wand — the Lasso's third mode cuts the clicked color area out of a picture.
import { test, expect } from '@playwright/test';

// 40×40: left half red, right half blue.
const HALVES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAAAOUlEQVR4nO3OoQ0AAAzDsP7/dAf2QqFBaOQ06bLxrvMjICAgICAgICAgICAgICAgICAgICAgICDgd9K5dDUMVjfLAAAAAElFTkSuQmCC',
  'base64',
);

test('Magic Wand cuts the clicked half of a picture out as a picture-filled shape', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import Image').setInputFiles({ name: 'halves.png', mimeType: 'image/png', buffer: HALVES });
  const picture = page.locator('section[aria-label="Stage"] use[data-savig-object]');
  await expect(picture).toHaveCount(1);

  await page.getByRole('button', { name: 'Lasso', exact: true }).click();
  await page.getByRole('button', { name: 'Magic wand' }).click();
  await expect(page.getByLabel('Cutout fill')).toHaveValue('picture');

  const b = (await picture.boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.25, b.y + b.height * 0.5);

  const cut = page.locator('section[aria-label="Stage"] g[data-savig-object] path').first();
  await expect(cut).toHaveAttribute('fill', /^url\(#savig-grad-.*-fill\)$/);
  await expect(page.locator('section[aria-label="Stage"] pattern')).toHaveCount(1);
  // The cutout covers the left half only.
  const cb = (await cut.boundingBox())!;
  expect(cb.width).toBeGreaterThan(b.width * 0.4);
  expect(cb.width).toBeLessThan(b.width * 0.6);
  expect(Math.abs(cb.x - b.x)).toBeLessThan(2);

  // Average color fill instead, on the blue half.
  await page.getByRole('button', { name: 'Lasso', exact: true }).click();
  await page.getByLabel('Cutout fill').selectOption('color');
  await page.mouse.click(b.x + b.width * 0.75, b.y + b.height * 0.5);
  await expect(page.locator('section[aria-label="Stage"] g[data-savig-object] path[fill="#0000ff"]')).toHaveCount(1);
});
