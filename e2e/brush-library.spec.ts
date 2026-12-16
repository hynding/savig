import { test, expect } from '@playwright/test';

// Roadmap 18: brush library — pick a built-in brush, save your own, and it survives a reload.
test('pick a built-in brush, save a brush, and find it again after reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Brush', exact: true }).click();

  const preset = page.getByLabel('Brush preset');
  await preset.selectOption({ label: 'Marker' });
  await expect(page.getByLabel('Taper in', { exact: true })).toHaveValue('0');
  await expect(preset).toHaveValue('builtin-marker');

  await preset.selectOption({ label: 'Ribbon' });
  await expect(page.getByLabel('Taper in', { exact: true })).toHaveValue('50');

  // Change an option: the picker falls back to Custom, then save it as a brush.
  const taperOut = page.getByLabel('Taper out', { exact: true });
  await taperOut.focus();
  await taperOut.press('ArrowLeft');
  await expect(preset).toHaveValue('');
  await page.getByRole('button', { name: 'Save brush…' }).click();
  await page.getByLabel('Brush name').fill('My ribbon');
  await page.getByRole('button', { name: 'Save brush', exact: true }).click();
  await expect(preset.locator('option', { hasText: 'My ribbon' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Delete brush' })).toBeVisible();

  // Draw with it: a tapered brush bakes a filled outline.
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 160);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 120);
  await page.mouse.move(box.x + 180, box.y + 180);
  await page.mouse.up();
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object]')).toHaveCount(1);

  await page.reload();
  await page.getByRole('button', { name: 'Brush', exact: true }).click();
  const again = page.getByLabel('Brush preset');
  await again.selectOption({ label: 'Pen' });
  await again.selectOption({ label: 'My ribbon' });
  await expect(page.getByLabel('Taper out', { exact: true })).toHaveValue('45');

  await page.getByRole('button', { name: 'Delete brush' }).click();
  await expect(again.locator('option', { hasText: 'My ribbon' })).toHaveCount(0);
});
