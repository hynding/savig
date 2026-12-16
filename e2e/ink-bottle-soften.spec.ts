import { test, expect } from '@playwright/test';

/** Roadmap 19: the Ink Bottle tool and Modify › Shape › Soften Fill Edges. */
test('ink bottle strokes a rectangle; soften fill edges adds banded edges', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(cx - 80, cy - 50);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy + 50, { steps: 5 });
  await page.mouse.up();
  const leaves = page.locator('section[aria-label="Stage"] [data-savig-object]');
  await expect(leaves).toHaveCount(1);

  await page.keyboard.press('f');
  await expect(page.getByRole('button', { name: 'Ink Bottle', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const options = page.getByRole('group', { name: 'Ink bottle options' });
  await options.getByLabel('Ink color').fill('#0055ff');
  await options.getByLabel('Ink width').fill('6');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.click(cx, cy);
  const shape = leaves.first().locator('rect, path').first();
  await expect(shape).toHaveAttribute('stroke', '#0055ff');
  await expect(shape).toHaveAttribute('stroke-width', '6');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(shape).not.toHaveAttribute('stroke', '#0055ff');

  // Soften Fill Edges on a pencil-drawn closed shape.
  await page.keyboard.press('Delete');
  await page.keyboard.press('v');
  await page.mouse.click(cx, cy);
  await page.keyboard.press('Delete');
  await expect(leaves).toHaveCount(0);
  await page.keyboard.press('d');
  await page.getByRole('group', { name: 'Pencil options' }).getByLabel('Mode').selectOption('straighten');
  await page.mouse.move(cx + 60, cy);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    await page.mouse.move(cx + Math.cos(a) * 60, cy + Math.sin(a) * 45);
  }
  await page.mouse.up();
  await page.keyboard.press('v');
  await expect(leaves).toHaveCount(1);

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('soften fill');
  await palette.getByLabel('Command search').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Soften Fill Edges' });
  await dialog.getByLabel('Distance').fill('12');
  await dialog.getByLabel('Number of steps').fill('3');
  await dialog.getByRole('button', { name: 'Apply Soften Fill Edges' }).click();
  await expect(leaves).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(leaves).toHaveCount(1);
});
