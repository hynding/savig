import { test, expect } from '@playwright/test';

/** Break Apart and Distribute to Layers (roadmap 16): text -> letters -> outlines. */
test('break a text into letters in place, outline one, then distribute', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const svg = stage.locator('svg').first();
  await page.getByRole('button', { name: 'Text' }).click();
  const box = (await svg.boundingBox())!;
  await page.mouse.click(box.x + 200, box.y + 200);
  const contentField = page.getByLabel('text content', { exact: true });
  await contentField.fill('HAT');
  await contentField.blur();
  const texts = stage.locator('[data-savig-object] text');
  await expect(texts).toHaveText('HAT');
  const before = (await texts.first().boundingBox())!;

  // Mod+B: one text per letter, together covering the same box.
  await page.keyboard.press('ControlOrMeta+b');
  await expect(texts).toHaveCount(3);
  await expect(texts).toHaveText(['H', 'A', 'T']);
  const boxes = await Promise.all([0, 1, 2].map(async (i) => (await texts.nth(i).boundingBox())!));
  const minX = Math.min(...boxes.map((b) => b.x));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  expect(Math.abs(minX - before.x)).toBeLessThan(2);
  expect(Math.abs(maxX - (before.x + before.width))).toBeLessThan(2);
  for (let i = 1; i < 3; i++) expect(boxes[i].x).toBeGreaterThan(boxes[i - 1].x);

  // Select just the "A" (Layers row) and break it again: it becomes a filled outline shape.
  const layers = page.locator('[aria-label="Layers"]');
  await layers.locator('[data-testid^="layer-"]', { has: page.locator('span', { hasText: /^A$/ }) }).click();
  const aBox = boxes[1];
  await page.keyboard.press('ControlOrMeta+b');
  await expect(texts).toHaveCount(2);
  const outline = stage.locator('[data-savig-object] path[fill-rule], [data-savig-object] path').first();
  await expect(outline).toBeVisible();
  const oBox = (await outline.boundingBox())!;
  expect(Math.abs(oBox.x - aBox.x)).toBeLessThan(aBox.width * 0.3);
  expect(oBox.width).toBeGreaterThan(aBox.width * 0.5);

  // Undo twice restores the single text.
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(texts).toHaveCount(1);
  await expect(texts).toHaveText('HAT');
});

test('distribute to layers frees a group\'s children', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const svg = stage.locator('svg').first();
  const box = (await svg.boundingBox())!;
  for (const x of [100, 260]) {
    await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
    await page.mouse.move(box.x + x, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + x + 80, box.y + 160);
    await page.mouse.up();
  }
  const rows = page.locator('[aria-label="Layers"] [data-testid^="layer-"]');
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ['Shift'] });
  await page.keyboard.press('ControlOrMeta+g');
  await expect(rows.and(page.locator('[data-depth="1"]'))).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+Shift+d');
  await expect(rows).toHaveCount(2);
  await expect(rows.and(page.locator('[data-depth="1"]'))).toHaveCount(0);
  await expect(stage.locator('[data-savig-object]')).toHaveCount(2);
});
