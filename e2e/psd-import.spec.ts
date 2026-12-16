import { test, expect } from '@playwright/test';
import { writePsd } from '../packages/services/src/import/psd/psdFixture';

// Photoshop import (roadmap 19, spec 2026-12-16-psd-import): File › Open opens a .psd as a new
// document, one bitmap per layer and groups kept; Library › Import PSD adds one as a symbol.
const solid = (w: number, h: number, c: number[]) => {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) out.set(c, i * 4);
  return out;
};
const PSD = writePsd({
  width: 200,
  height: 120,
  layers: [
    { name: 'Sky', rect: { left: 0, top: 0, right: 200, bottom: 120 }, rgba: solid(200, 120, [40, 90, 200, 255]) },
    { name: '</Layer group>', section: 3 },
    { name: 'Sun', rect: { left: 20, top: 20, right: 60, bottom: 60 }, rgba: solid(40, 40, [250, 200, 40, 255]) },
    { name: 'Cloud', rect: { left: 100, top: 30, right: 160, bottom: 50 }, rgba: solid(60, 20, [255, 255, 255, 255]), hidden: true },
    { name: 'Weather', section: 1 },
  ],
});

test('File › Open opens a .psd as a new document with its layers and groups', async ({ page }) => {
  await page.addInitScript((bytes) => {
    const w = window as unknown as { showOpenFilePicker?: unknown };
    w.showOpenFilePicker = async () => [{ getFile: async () => new File([new Uint8Array(bytes)], 'Scene.psd') }];
    window.confirm = () => true;
  }, [...PSD]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('Imported the Photoshop document "Scene".')).toBeVisible();
  await expect(page).toHaveTitle(/Scene/);
  const stage = page.locator('section[aria-label="Stage"]');
  await expect(stage.locator('use[data-savig-object]:visible')).toHaveCount(2); // the hidden cloud is not drawn
  const layers = page.locator('[aria-label="Layers"]');
  for (const name of ['Weather', 'Sun', 'Cloud', 'Sky']) await expect(layers.getByText(name, { exact: true }).first()).toBeVisible();
});

test('Library › Import PSD adds the document as a symbol, undone in one step', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import PSD').setInputFiles({ name: 'Scene.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: Buffer.from(PSD) });
  await expect(page.getByText('Imported the Photoshop document "Scene" as a symbol.')).toBeVisible();
  const stage = page.locator('section[aria-label="Stage"]');
  await expect(stage.locator('use[data-savig-object*="/"]:visible')).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(stage.locator('[data-savig-object]')).toHaveCount(0);
});
