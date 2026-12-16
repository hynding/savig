import { test, expect } from '@playwright/test';

// Video reference import (roadmap 18, 12/18): a video becomes a frame layer of pictures, by
// default a guide (reference) layer with the clip's sound, decoded by ffmpeg.wasm in the browser.
const CLIP = 'e2e/fixtures/clip.webm'; // 1 s, 8 fps, 160x120, with a tone

test('import a video as a reference frame layer with its sound', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByLabel('Import Video').setInputFiles(CLIP);
  const dialog = page.getByRole('dialog', { name: 'Import video' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Sample every').selectOption('3'); // 30 fps project -> 10 pictures a second
  await dialog.getByLabel('Max picture width').fill('80');
  await expect(dialog.getByTestId('video-import-note')).toContainText('held 3 frames each');
  await dialog.getByRole('button', { name: 'Import video frames' }).click();
  await expect(page.getByText('Imported 10 video frames and its sound as a reference layer (not exported).')).toBeVisible({ timeout: 90_000 });
  await expect(dialog).toBeHidden();

  const stage = page.locator('section[aria-label="Stage"]');
  await expect(stage.locator('[data-savig-object]')).toHaveCount(10);
  // Pictures are shared asset defs; the first one was scaled to the 80 px max width.
  const def = page.locator('svg[id^="savig-asset-img-"] image').first();
  await expect(def).toHaveAttribute('href', /^data:image\/jpeg;base64,/);
  await expect(def).toHaveAttribute('width', '80');

  await page.keyboard.press('Control+z');
  await expect(stage.locator('[data-savig-object]')).toHaveCount(0);
});

test('import part of a video as a plain, silent frame layer', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByLabel('Import Video').setInputFiles(CLIP);
  const dialog = page.getByRole('dialog', { name: 'Import video' });
  await dialog.getByLabel('Sample every').selectOption('3');
  await dialog.getByLabel('Video length seconds').fill('0.5');
  await dialog.getByLabel('Reference only').uncheck();
  await dialog.getByLabel('Include sound').uncheck();
  await expect(dialog.getByTestId('video-import-note')).toContainText('Up to 5 pictures');
  await dialog.getByRole('button', { name: 'Import video frames' }).click();
  await expect(page.getByText('Imported 5 video frames.', { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object]')).toHaveCount(5);
});

test('a video without sound still imports its pictures', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByLabel('Import Video').setInputFiles('e2e/fixtures/silent.webm'); // 0.5 s, 8 fps, no audio
  const dialog = page.getByRole('dialog', { name: 'Import video' });
  await dialog.getByLabel('Sample every').selectOption('3');
  await dialog.getByRole('button', { name: 'Import video frames' }).click();
  await expect(page.getByText('Imported 5 video frames as a reference layer (not exported).', { exact: true })).toBeVisible({ timeout: 90_000 });
});

test('cancel closes the dialog without importing', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import Video').setInputFiles(CLIP);
  const dialog = page.getByRole('dialog', { name: 'Import video' });
  await dialog.getByRole('button', { name: 'Cancel video import' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object]')).toHaveCount(0);
});
