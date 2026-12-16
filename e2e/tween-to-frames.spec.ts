/**
 * Roadmap 18: Convert tween to frame-by-frame. Key a rectangle's x at two times, run the palette
 * command, and the tween becomes a frame layer of static drawings, one showing at a time, whose
 * drawing moves as the playhead steps.
 */
import { expect, test } from '@playwright/test';

test('a tweened rectangle becomes one static drawing per frame', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const leaves = page.locator('section[aria-label="Stage"] [data-savig-object]');
  const visible = page.locator('section[aria-label="Stage"] [data-savig-object][visibility="visible"]');

  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 160);
  await page.mouse.up();
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  const xField = page.getByLabel('x', { exact: true });
  await xField.fill('100');
  await xField.blur();
  await page.getByTestId('timeline-ruler').click({ position: { x: 100, y: 10 } });
  await xField.fill('400');
  await xField.blur();
  await expect(leaves).toHaveCount(1);

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('convert tween to frame-by-frame');
  await expect(palette.getByRole('option').first()).toContainText('Convert tween to frame-by-frame');
  await palette.getByLabel('Command search').press('Enter');
  await expect(palette).toBeHidden();

  // Many drawings now, one showing at a time.
  expect(await leaves.count()).toBeGreaterThan(3);
  await expect(visible).toHaveCount(1);
  // Stepping a frame swaps which drawing shows.
  await page.getByTestId('timeline-ruler').click({ position: { x: 2, y: 10 } });
  const first = (await visible.first().getAttribute('data-savig-object'))!;
  await page.keyboard.press('.');
  await expect(visible).toHaveCount(1);
  await expect(visible.first()).not.toHaveAttribute('data-savig-object', first);

  // One undo step brings the tween back.
  await page.keyboard.press('Control+z');
  await expect(leaves).toHaveCount(1);
});
