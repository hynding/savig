// Sound sync, repeats and symbol sounds (roadmap 19): select a clip, edit it in the Inspector's
// Sound section, and give a symbol its own sounds in symbol edit mode.
import { expect, test } from '@playwright/test';
import { makeWav } from './util/wav';

async function importAudio(page: import('@playwright/test').Page) {
  await page.getByLabel('Import Audio').setInputFiles({ name: 't.wav', mimeType: 'audio/wav', buffer: makeWav() });
}

test('a clip takes Event sync and three repeats from the Inspector; undo restores it', async ({ page }) => {
  await page.goto('/');
  await importAudio(page);
  await page.locator('section[aria-label="Assets"]').locator('[data-testid^="asset-"]').click();
  const clip = page.getByTestId(/^audio-clip-/);
  await clip.click();
  const sound = page.getByTestId('inspector-sound');
  await expect(sound).toBeVisible();
  await sound.getByLabel('Sound sync').selectOption('event');
  const repeat = sound.getByLabel('Repeat count');
  await repeat.fill('3');
  await repeat.press('Enter');
  await expect(page.getByTestId(/^audio-clip-badge-/)).toHaveText('Event ×3');
  await sound.getByLabel('Loop sound').check();
  await expect(page.getByTestId(/^audio-clip-badge-/)).toHaveText('Event Loop');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); // shortcuts skip focused fields
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId(/^audio-clip-badge-/)).toHaveText('Event ×3');
  await sound.getByRole('button', { name: 'Remove sound' }).click();
  await expect(page.getByTestId(/^audio-clip-/)).toHaveCount(0);
});

test('inside a symbol, a placed sound belongs to the symbol, not the main timeline', async ({ page }) => {
  await page.goto('/');
  await importAudio(page);
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 120, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 180);
  await page.mouse.up();
  await page.locator('section[aria-label="Stage"] [data-savig-object]').first().click();
  await page.getByRole('button', { name: 'Create Symbol', exact: true }).click();
  await page.locator('section[aria-label="Stage"] [data-savig-object*="/"]').last().dblclick();
  await expect(page.getByTestId('edit-breadcrumb')).toBeVisible();

  await page.locator('section[aria-label="Assets"]').locator('[data-testid^="asset-"]').filter({ hasText: 't.wav' }).click();
  await page.getByTestId(/^audio-clip-/).click();
  await expect(page.getByTestId('inspector-sound')).toContainText('Sound in');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('edit-breadcrumb')).toHaveCount(0);
  await expect(page.getByTestId(/^audio-clip-/)).toHaveCount(0);
});
