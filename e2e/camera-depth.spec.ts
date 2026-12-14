import { test, expect, type Page } from '@playwright/test';

// Camera depth and attach to camera (roadmap 16, spec 2026-12-14-camera-depth): a layer at depth
// parallaxes while looking through the camera; an attached layer stays put; the world view (any
// other tool) always shows the authored layout.
async function setup(page: Page) {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 180, { steps: 3 });
  await page.mouse.up();
  return box;
}
const rect = (page: Page) => page.locator('section[aria-label="Stage"] [data-savig-object]').first();

async function pan(page: Page, box: { x: number; y: number }, dx: number) {
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 300 + dx, box.y + 300, { steps: 4 });
  await page.mouse.up();
}

test('a layer at depth moves half as far when the camera pans; attached layers stay put', async ({ page }) => {
  const box = await setup(page);
  const before = (await rect(page).boundingBox())!;

  const depth = page.getByLabel('Camera depth');
  await depth.fill('1000');
  await depth.press('Enter');
  await expect(page.getByTestId('camera-depth-hint')).toHaveText(/50% as fast/);
  await expect(page.getByTestId('inspector-camera-depth')).toContainText('Add a camera');

  // Through the camera, an 80px pan moves the far layer about 40px.
  await page.keyboard.press('a');
  await pan(page, box, 80);
  await expect.poll(async () => (await rect(page).boundingBox())!.x - before.x).toBeGreaterThan(25);
  const moved = (await rect(page).boundingBox())!.x - before.x;
  expect(moved).toBeLessThan(55);

  // The world view shows the authored place.
  await page.keyboard.press('v');
  await expect.poll(async () => Math.abs((await rect(page).boundingBox())!.x - before.x)).toBeLessThan(2);

  // Attached: it ignores the camera entirely.
  await rect(page).click();
  await page.getByLabel('Attach to camera').check();
  await expect(page.getByLabel('Camera depth')).toBeDisabled();
  await page.keyboard.press('a');
  await expect.poll(async () => Math.abs((await rect(page).boundingBox())!.x - before.x)).toBeLessThan(2);
  await pan(page, box, 60);
  await expect.poll(async () => Math.abs((await rect(page).boundingBox())!.x - before.x)).toBeLessThan(2);
});
