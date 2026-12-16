import { test, expect } from '@playwright/test';

/** Library management (roadmap 17, spec 2026-12-15-library-management): use counts, search, sort,
 *  unused items, Delete Unused, Duplicate and New Symbol, the preview pane, bitmap smoothing and
 *  Swap Bitmap. */
const svg = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="${fill}"/></svg>`;
const BLUE_2X2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAD0lEQVR4nGNgYPgPRmAKABf2A/1+6zfzAAAAAElFTkSuQmCC', 'base64');
const GREEN_4X2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAD0lEQVR4nGNgOMGAQMgcAFFaBkEnhbDxAAAAAElFTkSuQmCC', 'base64');
const RED_2X2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64');

test('search, sort, use counts and Delete Unused', async ({ page }) => {
  await page.goto('/');
  const assets = page.locator('section[aria-label="Assets"]');
  await assets.getByLabel('Import SVG').setInputFiles({ name: 'tree.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg('#c00')) });
  await assets.getByLabel('Import SVG').setInputFiles({ name: 'apple.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg('#0c0')) });
  const tree = assets.getByRole('button', { name: 'tree.svg', exact: true });
  await tree.click(); // places one
  const row = (name: string) => assets.getByRole('button', { name, exact: true }).locator('xpath=..');
  await expect(row('tree.svg').getByTestId('library-uses')).toHaveText('1');
  await expect(row('apple.svg').getByTestId('library-uses')).toHaveText('0');
  await expect(row('apple.svg')).toHaveAttribute('data-unused', 'true');
  await expect(assets.getByText('Unused (1)')).toBeVisible();

  // Sort by name puts apple first; search narrows the list.
  const names = () => assets.locator('[data-testid^="asset-"]').allTextContents();
  await expect.poll(names).toEqual(['tree.svg', 'apple.svg']);
  await assets.getByLabel('Sort library').selectOption('name');
  await expect.poll(names).toEqual(['apple.svg', 'tree.svg']);
  await assets.getByLabel('Search library').fill('TRE');
  await expect.poll(names).toEqual(['tree.svg']);
  await assets.getByLabel('Search library').fill('nothing');
  await expect(assets.getByText('No library items match.')).toBeVisible();
  await assets.getByLabel('Search library').fill('');
  await assets.getByLabel('Unused only').check();
  await expect.poll(names).toEqual(['apple.svg']);
  await assets.getByLabel('Unused only').uncheck();

  // The preview pane follows the hovered item.
  await row('tree.svg').getByRole('button', { name: 'tree.svg', exact: true }).hover();
  const preview = assets.getByTestId('library-preview');
  await expect(preview).toContainText('tree.svg');
  await expect(preview).toContainText('SVG graphic · 10 × 10 · 1 use');

  // Delete Unused removes apple in one undo step.
  await assets.getByRole('button', { name: 'Delete Unused' }).click();
  await expect.poll(names).toEqual(['tree.svg']);
  await expect(assets.getByRole('button', { name: 'Delete Unused' })).toBeDisabled();
  await page.locator('section[aria-label="Stage"]').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect.poll(names).toEqual(['apple.svg', 'tree.svg']);
});

test('Duplicate Symbol and New Symbol', async ({ page }) => {
  await page.goto('/');
  const box = (await page.locator('section[aria-label="Stage"] svg').first().boundingBox())!;
  const tools = page.getByRole('group', { name: 'Tools' });
  await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 120, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 170);
  await page.mouse.up();
  await tools.getByRole('button', { name: 'Select', exact: true }).click();
  await page.locator('section[aria-label="Stage"] [data-savig-object]').first().click();
  await page.getByRole('button', { name: 'Create Symbol', exact: true }).click();
  const section = page.getByTestId('symbols-section');
  await expect(section.getByText(/ \(1\)$/)).toHaveCount(1);
  await section.getByRole('button', { name: /^Duplicate / }).click();
  await expect(section.getByText(/ copy \(0\)$/)).toBeVisible();
  await expect(page.getByText('Unused (1)')).toBeVisible();

  await page.getByRole('button', { name: '+ New Symbol' }).click();
  await expect(page.getByTestId('edit-breadcrumb')).toBeVisible();
  await expect(section.getByText(/^Symbol( \d+)? \(0\)$/)).toBeVisible();
});

test('bitmap smoothing, Replace and Swap Bitmap', async ({ page }) => {
  await page.goto('/');
  const assets = page.locator('section[aria-label="Assets"]');
  await assets.getByLabel('Import Image').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: RED_2X2 });
  const image = page.locator('section[aria-label="Stage"] image').first();
  await expect(image).toBeAttached();
  await expect(image).not.toHaveAttribute('image-rendering', /.*/);

  // The Inspector toggles smoothing for the bitmap; the Stage draws it pixelated.
  await page.getByLabel('smoothing', { exact: true }).uncheck();
  await expect(image).toHaveAttribute('image-rendering', 'pixelated');

  // A second bitmap joins the library (placed and selected); swap that object back to red.
  await assets.getByLabel('Import Image').setInputFiles({ name: 'blue.png', mimeType: 'image/png', buffer: BLUE_2X2 });
  await page.getByLabel('swap bitmap').selectOption({ label: 'red' });
  const row = (name: string) => assets.getByRole('button', { name: `🖼 ${name}`, exact: true }).locator('xpath=..');
  await expect(row('red').getByTestId('library-uses')).toHaveText('2');
  await expect(row('blue').getByTestId('library-uses')).toHaveText('0');
  await expect(page.locator('section[aria-label="Stage"] image[image-rendering="pixelated"]')).toHaveCount(1); // red's def

  // Replace from the preview pane keeps the item, its uses and its smoothing; the pane toggles it.
  await row('red').getByRole('button', { name: '🖼 red', exact: true }).hover();
  const preview = assets.getByTestId('library-preview');
  await expect(preview).toContainText('Bitmap · 2 × 2 · 2 uses');
  await preview.getByLabel('Replace bitmap').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: GREEN_4X2 });
  await expect(preview).toContainText('Bitmap · 4 × 2 · 2 uses');
  await expect(preview.getByLabel('Smooth pixels')).not.toBeChecked();
  await preview.getByLabel('Smooth pixels').check();
  await expect(page.locator('section[aria-label="Stage"] image[image-rendering="pixelated"]')).toHaveCount(0);
});
