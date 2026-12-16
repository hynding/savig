/** Rotate view and Time Scrub tools (roadmap 19). */
import { expect, test } from '@playwright/test';

test('the rotate view tool turns the view, and the chip resets it', async ({ page }) => {
  await page.goto('/');
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const content = svg.locator('> g').first();
  const box = (await svg.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.keyboard.press('h');
  // From right of the centre round to below it, Shift snapping: a quarter turn.
  await page.mouse.move(cx + 150, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 100, cy + 100, { steps: 4 });
  await page.keyboard.down('Shift');
  await page.mouse.move(cx, cy + 150, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(page.getByTestId('view-rotation')).toHaveText(/90°/);
  await expect(content).toHaveAttribute('transform', /rotate\(90,/);

  // Drawing still lands under the pointer while the view is turned.
  await page.keyboard.press('r');
  await page.mouse.move(cx + 40, cy + 40);
  await page.mouse.down();
  await page.mouse.move(cx + 100, cy + 80, { steps: 3 });
  await page.mouse.up();
  const drawn = page.locator('section[aria-label="Stage"] [data-savig-object]').first();
  const r = (await drawn.boundingBox())!;
  expect(Math.abs(r.x - (cx + 40))).toBeLessThan(6);
  expect(Math.abs(r.y - (cy + 40))).toBeLessThan(6);

  await page.getByTestId('view-rotation').click();
  await expect(page.getByTestId('view-rotation')).toHaveCount(0);
  await expect(content).not.toHaveAttribute('transform', /rotate/);
});

test('the time scrub tool drags the playhead from the Stage', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + 150, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 210, box.y + 140);
  await page.mouse.up();
  const ruler = page.getByTestId('timeline-ruler');
  await ruler.click({ position: { x: 200, y: 10 } });
  const x = page.getByLabel('x', { exact: true });
  await x.fill('400');
  await x.press('Enter');
  await ruler.click({ position: { x: 0, y: 10 } });
  const playhead = page.getByTestId('playhead');
  const p0 = (await playhead.boundingBox())!.x;

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('z');
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 300, { steps: 6 }); // 120 px = 30 frames = 1 s
  await page.mouse.up();
  await expect.poll(async () => (await playhead.boundingBox())!.x - p0).toBeGreaterThan(80);
});
