import { test, expect } from '@playwright/test';

// Roadmap 18: Asset Warp — pin a rectangle at both ends, drag one pin and the drawing bends.
test('Asset Warp: add two pins, drag one to bend the drawing, double-click to remove it', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 150, box.y + 150);
  await page.mouse.down();
  await page.mouse.move(box.x + 350, box.y + 190);
  await page.mouse.up();

  await page.getByRole('button', { name: /^Asset Warp/ }).click();
  const area = page.getByTestId('warp-pin-area');
  await expect(area).toBeVisible();
  await page.mouse.click(box.x + 160, box.y + 170);
  await page.mouse.click(box.x + 340, box.y + 170);
  const pins = page.locator('[data-testid="warp-pins"] circle[data-pin]');
  await expect(pins).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Asset Warp (2)' })).toBeVisible();

  const shape = page.locator('section[aria-label="Stage"] g[data-savig-object] path').first();
  const before = (await shape.boundingBox())!;
  const right = (await pins.nth(1).boundingBox())!;
  await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2);
  await page.mouse.down();
  await page.mouse.move(right.x + right.width / 2, right.y + 60, { steps: 5 });
  await expect(page.getByTestId('warp-pin-preview')).toBeVisible();
  await page.mouse.up();
  await expect.poll(async () => (await shape.boundingBox())!.height).toBeGreaterThan(before.height + 30);

  const moved = (await pins.nth(1).boundingBox())!;
  await page.mouse.dblclick(moved.x + moved.width / 2, moved.y + moved.height / 2);
  await expect(pins).toHaveCount(1);
});
