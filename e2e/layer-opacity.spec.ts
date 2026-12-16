/**
 * Roadmap 18: layer opacity. A group's opacity fades everything in it on the Stage.
 */
import { expect, test } from '@playwright/test';

test('setting a group opacity fades both drawings in it', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const tools = page.getByRole('group', { name: 'Tools' });
  const drawRect = async (x0: number, y0: number, x1: number, y1: number) => {
    await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
    await page.mouse.move(box.x + x0, box.y + y0);
    await page.mouse.down();
    await page.mouse.move(box.x + x1, box.y + y1);
    await page.mouse.up();
  };
  await drawRect(120, 100, 200, 170);
  await drawRect(380, 280, 460, 350);
  const objects = page.locator('section[aria-label="Stage"] [data-savig-object]');
  await expect(objects).toHaveCount(2);
  await objects.nth(0).click();
  await objects.nth(1).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Group', exact: true }).click();
  await expect(page.getByText(/\(group\)/)).toBeVisible();

  const field = page.getByLabel('Group opacity');
  await expect(field).toHaveValue('1');
  await field.fill('0.4');
  await field.press('Enter');
  await expect(objects.nth(0)).toHaveAttribute('opacity', '0.4');
  await expect(objects.nth(1)).toHaveAttribute('opacity', '0.4');

  // Back to opaque: both drawings draw at full strength again.
  await field.fill('1');
  await field.press('Enter');
  await expect(objects.nth(0)).toHaveAttribute('opacity', '1');
  await expect(objects.nth(1)).toHaveAttribute('opacity', '1');
});
