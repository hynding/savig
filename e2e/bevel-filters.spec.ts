import { test, expect } from '@playwright/test';

// Roadmap 17 (9/17), spec 2026-12-15-bevel-gradient-filters: add a bevel from the Inspector, switch
// its type and colors, then add a gradient glow from the palette and edit its ramp.
test('bevel and gradient glow filters from the Inspector and the palette', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 100, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 240);
  await page.mouse.up();
  const id = (await page.locator('[data-savig-object]').first().getAttribute('data-savig-object'))!;
  const def = page.locator(`filter[id="savig-filter-${id}"]`);

  await page.getByTestId('inspector-add-filter').selectOption('bevel');
  await expect(page.getByTestId('filter-card-0')).toHaveAttribute('data-filter-kind', 'bevel');
  await expect(def.locator('feOffset')).not.toHaveCount(0);
  await expect(page.locator(`[data-testid="filter-group-savig-filter-${id}"] [data-savig-object="${id}"]`)).toHaveCount(1);

  // Type, knockout and the shadow color.
  await page.getByLabel('Bevel type').selectOption({ label: 'Full' });
  await expect(page.getByLabel('Bevel type')).toHaveValue('2');
  await page.getByLabel('Bevel knockout').check();
  await expect(page.getByLabel('Bevel knockout')).toBeChecked();
  await page.getByLabel('Bevel shadow color').fill('#00ff00');
  await expect(def.locator('feFlood[flood-color="#00ff00"]')).toHaveCount(1);

  // Gradient glow from the palette, with a ramp editor.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('add gradient glow');
  await palette.getByLabel('Command search').press('Enter');
  await expect(page.getByTestId('filter-card-1')).toHaveAttribute('data-filter-kind', 'gradientGlow');
  const ramp = page.getByRole('group', { name: 'Gradient glow ramp' });
  const stops = await ramp.getByLabel(/^Gradient glow stop \d+ color$/).count();
  await ramp.getByRole('button', { name: 'add Gradient glow stop' }).click();
  await expect(ramp.getByLabel(/^Gradient glow stop \d+ color$/)).toHaveCount(stops + 1);
  await ramp.getByRole('button', { name: `remove Gradient glow stop ${stops + 1}` }).click();
  await expect(ramp.getByLabel(/^Gradient glow stop \d+ color$/)).toHaveCount(stops);

  // Undo walks back the ramp edits and the filter.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('filter-card-1')).toHaveCount(0);
  await expect(page.getByTestId('filter-card-0')).toHaveAttribute('data-filter-kind', 'bevel');
});
