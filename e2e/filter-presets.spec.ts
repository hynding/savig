import { test, expect } from '@playwright/test';

// Roadmap 17 (10/17), spec 2026-12-15-filter-presets: apply a built-in preset, save an object's
// filters as my preset, apply it to two other objects at once, and find it again after a reload.
test('filter presets: apply, save, apply to many, persist', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const draw = async (x: number) => {
    await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
    await page.mouse.move(box.x + x, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + x + 60, box.y + 160);
    await page.mouse.up();
  };
  await draw(60);
  const presets = page.getByTestId('filter-presets');

  // A built-in: Neon = two glows.
  await presets.getByLabel('apply filter preset').selectOption({ label: 'Neon' });
  await expect(page.getByTestId('filter-card-1')).toHaveAttribute('data-filter-kind', 'glow');

  // Add a bevel too and save the stack.
  await page.getByTestId('inspector-add-filter').selectOption('bevel');
  await presets.getByRole('button', { name: 'Save preset…' }).click();
  await presets.getByLabel('Filter preset name').fill('Neon bevel');
  await presets.getByLabel('Filter preset name').press('Enter');

  // Two more rectangles, then select all three and apply my preset to every one.
  await draw(200);
  await draw(340);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.mouse.click(box.x + 90, box.y + 130);
  await page.keyboard.down('Shift');
  await page.mouse.click(box.x + 230, box.y + 130);
  await page.mouse.click(box.x + 370, box.y + 130);
  await page.keyboard.up('Shift');
  await expect(page.getByText('3 objects selected')).toBeVisible();
  await page.getByTestId('filter-presets').getByLabel('apply filter preset').selectOption({ label: 'Neon bevel' });
  await expect(page.locator('filter[id^="savig-filter-"]')).toHaveCount(3);
  await expect(page.locator('filter[id^="savig-filter-"] feOffset').first()).toBeAttached();

  // Undo is one step for the whole selection.
  await page.keyboard.press('Control+z');
  await expect(page.locator('filter[id^="savig-filter-"]')).toHaveCount(1);

  // My presets survive a reload (browser storage).
  await page.reload();
  await draw(60);
  await page.getByTestId('filter-presets').getByRole('button', { name: '⋯' }).click();
  await expect(page.getByRole('group', { name: 'My filter presets' }).getByText('Neon bevel')).toBeVisible();
  await page.getByRole('button', { name: 'Delete filter preset Neon bevel' }).click();
  await expect(page.getByText('No saved filter presets yet.')).toBeVisible();
});
