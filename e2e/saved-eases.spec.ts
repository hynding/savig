/**
 * Roadmap 18: ease presets and saved eases. Pick a built-in preset for a keyframe, save the curve
 * under a name, and the saved ease comes back with the document after a reload.
 */
import { expect, test } from '@playwright/test';

test('pick an ease preset, save it, and find it again after a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.mouse.click(box.x + 80, box.y + 80);
  await page.mouse.click(box.x + 180, box.y + 120);
  await page.mouse.dblclick(box.x + 240, box.y + 80);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  const xField = page.getByLabel('x', { exact: true });
  await xField.fill('100');
  await xField.blur();
  await page.getByTestId('timeline-ruler').click({ position: { x: 100, y: 10 } });
  await xField.fill('400');
  await xField.blur();

  const diamond = page.locator('[data-testid^="keyframe-"][data-testid*="-x-"]').first();
  await diamond.click();
  await page.getByRole('combobox', { name: 'Ease preset' }).selectOption({ label: 'Back Out' });
  await expect(page.getByTestId('easing-readback')).toHaveText('cubic-bezier(0.34, 1.5, 0.64, 1)');

  await page.getByLabel('Ease name').fill('Bouncy');
  await page.getByRole('button', { name: 'Save ease', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Ease preset' }).locator('option:checked')).toHaveText('Bouncy');

  await page.waitForTimeout(1300);
  await page.reload();
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.locator('section[aria-label="Stage"] [data-savig-object]').first().click({ force: true });
  await page.locator('[data-testid^="keyframe-"][data-testid*="-x-"]').first().click();
  const picker = page.getByRole('combobox', { name: 'Ease preset' });
  await expect(picker.locator('optgroup[label="Saved"] option')).toHaveText(['Bouncy']);
  await expect(page.getByTestId('easing-readback')).toHaveText('cubic-bezier(0.34, 1.5, 0.64, 1)');
});
