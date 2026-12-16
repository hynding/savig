import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Animate document import (roadmap 18, spec 2026-12-16-fla-import): File › Open and a drop on the
// Stage open a .fla as a new document. The fixture is self-authored: a symbol tweened across the
// stage (eased, its tint fading), a mask layer over a stripe, a static text, a coloured stage.
const FLA = readFileSync('e2e/fixtures/tween.fla');

test('File › Open opens a .fla as a new document whose tween plays', async ({ page }) => {
  await page.addInitScript((bytes) => {
    const w = window as unknown as { showOpenFilePicker?: unknown };
    w.showOpenFilePicker = async () => [{ getFile: async () => new File([new Uint8Array(bytes)], 'tween.fla') }];
    window.confirm = () => true;
  }, [...FLA]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('Imported the Animate document "tween".')).toBeVisible();
  await expect(page).toHaveTitle(/tween/);
  const stage = page.locator('section[aria-label="Stage"]');
  // The ball is a symbol instance: one leaf inside it.
  // Each keyframe has its own ball; only the current one is shown.
  const ball = stage.locator('[data-savig-object*="/"]:visible');
  await expect(ball).toHaveCount(1);
  // The tint is a colour matrix on the instance.
  await expect(stage.locator('feColorMatrix[type="matrix"]')).toHaveCount(1);
  const left = () => ball.first().evaluate((el) => el.getBoundingClientRect().left);
  const start = await left();
  for (let i = 0; i < 9; i++) await page.keyboard.press('.');
  await expect.poll(left).toBeGreaterThan(start + 40);
  // Layers: the mask, the masked stripe, the text and the stage colour came across.
  const layers = page.locator('[aria-label="Layers"]');
  for (const name of ['Title', 'Ball', 'Window', 'Stripes', 'Background']) await expect(layers.getByText(name, { exact: true }).first()).toBeVisible();
  await expect(stage.locator('mask')).not.toHaveCount(0);
  await expect(stage.getByText('Hello Savig')).toBeVisible();
});

test('a .fla dropped on the Stage opens in its own tab', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const svg = stage.locator('svg').first();
  await svg.waitFor();
  await svg.evaluate((el, data) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], 'tween.fla'));
    const r = el.getBoundingClientRect();
    for (const type of ['dragover', 'drop']) {
      el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + 50, clientY: r.y + 50 }));
    }
  }, [...FLA]);
  await expect(page.getByText('Imported the Animate document "tween".')).toBeVisible();
  await expect(stage.locator('[data-savig-object*="/"]:visible')).toHaveCount(1);
  // The untouched Untitled document was replaced, so there is still one tab.
  await expect(page).toHaveTitle(/tween/);
});
