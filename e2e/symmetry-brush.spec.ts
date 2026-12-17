import { test, expect } from '@playwright/test';

/** Symmetry brush (roadmap 20): Mirror paints the stroke and its reflection as one group (one undo
 *  step); Rotate paints N copies; Alt+click moves the centre the guides show. */
test('mirror and rotate symmetry with the Brush', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const svg = stage.locator('svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Brush', exact: true }).click();
  const opts = page.getByRole('group', { name: 'Brush options' });
  await opts.getByLabel('Symmetry').selectOption('mirror');
  await expect(stage.getByTestId('symmetry-guides').locator('line')).toHaveCount(1);

  // A stroke right of the centre line.
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx + 40, cy - 40);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy, { steps: 6 });
  await page.mouse.move(cx + 80, cy + 40, { steps: 6 });
  await page.mouse.up();

  const layers = page.locator('[aria-label="Layers"]');
  await expect(layers.getByText('Symmetry', { exact: true })).toBeVisible();
  const strokes = stage.locator('[data-savig-object] path');
  await expect(strokes).toHaveCount(2);
  const [a, b] = [(await strokes.nth(0).boundingBox())!, (await strokes.nth(1).boundingBox())!];
  // Mirror images either side of the centre line.
  const mids = [a.x + a.width / 2, b.x + b.width / 2].sort((p, q) => p - q);
  expect(mids[0]).toBeLessThan(cx);
  expect(mids[1]).toBeGreaterThan(cx);
  expect(Math.abs(cx - mids[0] - (mids[1] - cx))).toBeLessThan(4);

  await page.keyboard.press('Control+z');
  await expect(strokes).toHaveCount(0);

  // Rotate with 5 copies about a centre moved by Alt+click.
  await opts.getByLabel('Symmetry').selectOption('rotate');
  await opts.getByLabel('Symmetry copies').fill('5');
  await expect(stage.getByTestId('symmetry-guides').locator('line')).toHaveCount(5);
  const ring = stage.getByTestId('symmetry-guides').locator('circle');
  const before = (await ring.boundingBox())!;
  await page.keyboard.down('Alt');
  await page.mouse.click(cx - 100, cy - 50);
  await page.keyboard.up('Alt');
  const after = (await ring.boundingBox())!;
  expect(after.x).toBeLessThan(before.x - 50);
  await expect(opts.getByRole('button', { name: 'Centre artboard' })).toBeVisible();

  await page.mouse.move(cx - 60, cy - 50);
  await page.mouse.down();
  await page.mouse.move(cx - 20, cy - 30, { steps: 6 });
  await page.mouse.up();
  await expect(strokes).toHaveCount(5);
});
