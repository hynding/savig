/** Edit Multiple Frames (roadmap 16): every drawing of a frame layer shows, selects and moves
 *  together; off again, only the playhead's drawing shows. */
import { expect, test } from '@playwright/test';

test('edit multiple frames shows, selects and moves every frame\'s drawing', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const svg = stage.locator('svg').first();
  const box = (await svg.boundingBox())!;

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('new frame-by-frame layer');
  await palette.getByLabel('Command search').press('Enter');
  await expect(palette).toBeHidden();

  const drawRect = async (x: number) => {
    await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
    await page.mouse.move(box.x + x, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + x + 50, box.y + 150);
    await page.mouse.up();
  };
  // Frame 1: a rect at 100. Frame 3: a blank key with a rect at 300.
  await drawRect(100);
  await page.keyboard.press('.');
  await page.keyboard.press('.');
  await page.keyboard.press('F7');
  await drawRect(300);

  const leaves = stage.locator('[data-savig-object]');
  const visible = async () =>
    leaves.evaluateAll((els) => els.filter((e) => e.getAttribute('visibility') !== 'hidden' && e.querySelector('rect, path')).length);
  await expect.poll(visible).toBe(1);

  await page.getByRole('button', { name: 'Multi-frame', exact: true }).click();
  await expect(page.getByLabel('First frame')).toHaveValue('1');
  await expect.poll(visible).toBe(2);

  // Select every drawing in range, then nudge them all right by 10 px with the arrow key.
  await page.getByRole('group', { name: 'Edit multiple frames range' }).getByRole('button', { name: 'Select all' }).click();
  const xs = async () =>
    leaves.evaluateAll((els) =>
      els.filter((e) => e.querySelector('rect, path')).map((e) => Math.round(e.getBoundingClientRect().x)).sort((a, b) => a - b),
    );
  const before = await xs();
  await svg.hover({ position: { x: 5, y: 5 } });
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await xs()).map((x, i) => x - before[i])).toEqual([
    expect.any(Number), expect.any(Number),
  ]);
  const moved = (await xs()).map((x, i) => x - before[i]);
  expect(moved[0]).toBeGreaterThan(3);
  expect(Math.abs(moved[0] - moved[1])).toBeLessThanOrEqual(1);

  // Narrow the range to frame 3 (the playhead's key): frame 1's drawing is hidden again.
  await page.getByLabel('First frame').fill('3');
  await expect.poll(visible).toBe(1);
  await page.getByRole('button', { name: 'Multi-frame', exact: true }).click();
  await expect(page.getByLabel('First frame')).toHaveCount(0);
});
