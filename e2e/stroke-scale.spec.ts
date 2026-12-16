import { test, expect } from '@playwright/test';

/** Roadmap 19: stroke scale modes — a "none" stroke keeps its width when the shape is scaled. */
test('stroke scale none keeps the stroke width as the shape scales; normal scales it', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(cx - 60, cy - 40);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 40, { steps: 5 });
  await page.mouse.up();

  // Give it a 6 px stroke with the Ink Bottle, then select it again.
  await page.keyboard.press('f');
  await page.getByRole('group', { name: 'Ink bottle options' }).getByLabel('Ink width').fill('6');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.click(cx, cy);
  await page.keyboard.press('v');
  await page.mouse.click(cx, cy);

  const shape = page.locator('section[aria-label="Stage"] [data-savig-object] rect').first();
  await expect(shape).toHaveAttribute('stroke-width', '6');
  await page.getByLabel('stroke scale', { exact: true }).selectOption('none');
  for (const axis of ['scaleX', 'scaleY']) {
    const f = page.getByLabel(axis, { exact: true });
    await f.fill('2');
    await f.blur();
  }
  await expect(shape).toHaveAttribute('stroke-width', '3');
  await page.getByLabel('stroke scale', { exact: true }).selectOption('hairline');
  await expect(shape).toHaveAttribute('stroke-width', '0.5');
  await page.getByLabel('stroke scale', { exact: true }).selectOption('normal');
  await expect(shape).toHaveAttribute('stroke-width', '6');
});
