import { test, expect } from '@playwright/test';

/** Workspaces (roadmap 20): hide, move and resize panels from the Workspace dialog and the Stage
 *  edges; the layout survives a reload and resets to the default. */
test('hide, move and resize panels, kept across a reload', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const width0 = (await stage.boundingBox())!.width;

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('Workspace…');
  await palette.getByLabel('Command search').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Workspace' });
  await expect(dialog).toBeVisible();

  // Hide the Timeline and Swatches; move the Inspector to the left under Layers.
  await dialog.getByLabel('Show Timeline').uncheck();
  await expect(page.locator('section[aria-label="Timeline"]')).toHaveCount(0);
  await dialog.getByLabel('Show Swatches').uncheck();
  await dialog.getByLabel('Inspector column').selectOption('left');
  await expect(page.locator('section[aria-label="Inspector"]')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Move Inspector up', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Move Inspector down', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Done' }).click();

  // The right column collapsed, so the Stage is wider.
  await expect.poll(async () => (await stage.boundingBox())!.width).toBeGreaterThan(width0 + 200);
  const left = page.locator('section[aria-label="Assets"]');

  // Drag the left edge of the Stage to widen the left column.
  const leftW = (await left.boundingBox())!.width;
  const edge = (await page.getByRole('separator', { name: 'Resize left panels' }).boundingBox())!;
  await page.mouse.move(edge.x + 2, edge.y + 100);
  await page.mouse.down();
  await page.mouse.move(edge.x + 82, edge.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await left.boundingBox())!.width).toBeGreaterThan(leftW + 60);

  // Kept across a reload.
  await page.reload();
  await expect(page.locator('section[aria-label="Timeline"]')).toHaveCount(0);
  await expect(page.locator('section[aria-label="Inspector"]')).toHaveCount(0);

  // Reset from the palette.
  await page.keyboard.press('Control+k');
  await palette.getByLabel('Command search').fill('Reset workspace');
  await palette.getByLabel('Command search').press('Enter');
  await expect(page.locator('section[aria-label="Timeline"]')).toHaveCount(1);
  await expect(page.locator('section[aria-label="Inspector"]')).toHaveCount(1);
  await expect.poll(async () => Math.round((await stage.boundingBox())!.width)).toBe(Math.round(width0));
});
