import { test, expect, type Page } from '@playwright/test';
import { pressFirstShortcut } from './util/keys';

/** Modify › Shape (roadmap 19): Expand Fill, Optimize Curves, Smooth and Straighten. */
async function drawLoop(page: Page) {
  const options = page.getByRole('group', { name: 'Pencil options' });
  await pressFirstShortcut(page, 'd', () => expect(options).toBeVisible({ timeout: 1000 }));
  await options.getByLabel('Mode').selectOption('ink');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx + 60, cy);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    await page.mouse.move(cx + Math.cos(a) * (60 + (i % 2) * 4), cy + Math.sin(a) * 45);
  }
  await page.mouse.up();
  await page.keyboard.press('v');
}

async function runCommand(page: Page, search: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill(search);
  await palette.getByLabel('Command search').press('Enter');
  await expect(palette).toBeHidden();
}

test('expand fill, optimize, smooth and straighten a drawn shape', async ({ page }) => {
  await page.goto('/');
  await drawLoop(page);
  const objects = page.locator('section[aria-label="Stage"] [data-savig-object]');
  await expect(objects).toHaveCount(1);
  const path = objects.first().locator('path').first();
  const width = async () => (await path.boundingBox())!.width;
  const nodes = async () => ((await path.getAttribute('d')) ?? '').match(/[LC]/g)?.length ?? 0;

  const w0 = await width();
  await runCommand(page, 'expand fill');
  const dialog = page.getByRole('dialog', { name: 'Expand Fill' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Distance').fill('10');
  await dialog.getByRole('button', { name: 'Apply Expand Fill' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(width).toBeGreaterThan(w0 + 8);

  // Inset back the same distance.
  await runCommand(page, 'expand fill');
  await dialog.getByLabel('Distance').fill('10');
  await dialog.getByLabel('Inset').check();
  await dialog.getByRole('button', { name: 'Apply Expand Fill' }).click();
  await expect.poll(width).toBeLessThan(w0 + 3);

  // Optimize from its shortcut: fewer segments.
  const n0 = await nodes();
  await page.keyboard.press('Control+Alt+Shift+KeyC');
  const optimize = page.getByRole('dialog', { name: 'Optimize Curves' });
  await optimize.getByLabel('Optimization strength', { exact: true }).fill('100');
  await optimize.getByRole('button', { name: 'Apply Optimize Curves' }).click();
  await expect.poll(nodes).toBeLessThan(n0);

  await runCommand(page, 'smooth');
  await expect.poll(async () => ((await path.getAttribute('d')) ?? '').includes('C')).toBe(true);

  // Straighten snaps the near-oval loop to an ellipse (four curves); one undo brings back the smoothed path.
  const smoothed = await path.getAttribute('d');
  await runCommand(page, 'straighten');
  await expect.poll(async () => ((await path.getAttribute('d')) ?? '').match(/C/g)?.length).toBe(4);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(path).toHaveAttribute('d', smoothed!);
});
