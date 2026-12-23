import { test, expect } from '@playwright/test';
import { pressFirstShortcut } from './util/keys';

/** Deco fills (roadmap 20): Shape > Deco Fill… fills the artboard with a grid of tiles as one group
 *  (one undo step); a vine grows through the selected rectangle only. */
test('deco grid fills the artboard and a vine fills a selection', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const layers = page.locator('[aria-label="Layers"]');
  const openDeco = async () => {
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await pressFirstShortcut(page, 'Control+k', () => expect(palette).toBeVisible({ timeout: 1000 }));
    await palette.getByLabel('Command search').fill('deco fill');
    await palette.getByLabel('Command search').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Deco Fill' });
    await expect(dialog).toBeVisible();
    return dialog;
  };

  let dialog = await openDeco();
  await dialog.getByLabel('Spacing X').fill('100');
  await dialog.getByLabel('Spacing Y').fill('100');
  await dialog.getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(layers.getByText('Deco grid', { exact: true })).toBeVisible();
  const tiles = stage.locator('[data-savig-object*="/"]');
  expect(await tiles.count()).toBeGreaterThan(10);

  await page.keyboard.press('Control+z');
  await expect(layers.getByText('Deco grid', { exact: true })).toHaveCount(0);

  // A rectangle, selected, then a vine inside it.
  const box = (await stage.locator('svg').first().boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 100, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 280, { steps: 4 });
  await page.mouse.up();
  dialog = await openDeco();
  await expect(dialog.getByLabel('Fill area')).toHaveValue('selection');
  await dialog.getByLabel('Deco pattern').selectOption('vine');
  await dialog.getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(layers.getByText('Deco vine', { exact: true })).toBeVisible();
});
