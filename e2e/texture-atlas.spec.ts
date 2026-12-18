import { test, expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

/** Texture atlas export (roadmap 20): a rectangle turned into a symbol is exported as a zip of
 *  <name>.png + <name>.json; its one frame is trimmed to the drawn rectangle, carries a pivot at
 *  the symbol's origin, and the PNG matches the atlas size. Real canvas rasterization. */
test('Export Texture Atlas… packs a symbol trimmed to its drawing', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __savedChunks?: Uint8Array[]; __savedName?: string; showSaveFilePicker?: unknown };
    w.__savedChunks = [];
    w.showSaveFilePicker = async (o: { suggestedName?: string }) => {
      w.__savedName = o?.suggestedName;
      return {
        createWritable: async () => ({
          write: async (chunk: Uint8Array) => void w.__savedChunks!.push(chunk),
          close: async () => {},
        }),
      };
    };
  });
  await page.goto('/');

  // Draw a rectangle and make it a symbol.
  const stage = page.locator('section[aria-label="Stage"]');
  const tools = page.getByRole('group', { name: 'Tools' });
  const box = (await stage.locator('svg').first().boundingBox())!;
  await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 160);
  await page.mouse.up();
  await tools.getByRole('button', { name: 'Select', exact: true }).click();
  await page.mouse.click(box.x + 130, box.y + 110);
  await page.getByRole('button', { name: 'Create Symbol', exact: true }).click();

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('Export Texture Atlas');
  await palette.getByLabel('Command search').press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Export Texture Atlas' });
  await expect(dialog.getByTestId('atlas-summary')).toHaveText('1 symbol · 1 frame');
  const include = dialog.getByRole('checkbox', { name: /^Include / });
  await include.uncheck();
  await expect(dialog.getByRole('alert')).toHaveText('Choose at least one symbol.');
  await expect(dialog.getByRole('button', { name: 'Export atlas' })).toBeDisabled();
  await include.check();
  await dialog.getByLabel('Atlas scale').fill('0.5');
  await dialog.getByRole('button', { name: 'Export atlas' }).click();

  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __savedChunks: Uint8Array[] }).__savedChunks.length), { timeout: 60_000 })
    .toBeGreaterThan(0);
  await expect(dialog).not.toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __savedName?: string }).__savedName)).toMatch(/-atlas\.zip$/);
  const bytes = Buffer.concat(
    (await page.evaluate(() => (window as unknown as { __savedChunks: Uint8Array[] }).__savedChunks.map((c) => Array.from(c)))).map((a) => Buffer.from(a)),
  );
  const files = unzipSync(new Uint8Array(bytes));
  const pngName = Object.keys(files).find((n) => n.endsWith('.png'))!;
  const jsonName = Object.keys(files).find((n) => n.endsWith('.json'))!;
  const atlas = JSON.parse(strFromU8(files[jsonName]));
  expect(atlas.meta.image).toBe(pngName);
  expect(atlas.meta.scale).toBe('0.5');
  const [anim] = Object.keys(atlas.animations);
  expect(atlas.animations[anim]).toHaveLength(1);
  const frame = atlas.frames[atlas.animations[anim][0]];
  expect(frame.trimmed).toBe(true);
  // Trimmed to the rectangle (plus its stroke): smaller than the captured source on both axes.
  expect(frame.frame.w).toBeGreaterThan(20);
  expect(frame.frame.w).toBeLessThan(frame.sourceSize.w);
  expect(frame.frame.h).toBeLessThan(frame.sourceSize.h);
  expect(Number.isFinite(frame.pivot.x) && Number.isFinite(frame.pivot.y)).toBe(true); // the symbol origin, often outside the drawing
  const png = Buffer.from(files[pngName]);
  expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
  expect(png.readUInt32BE(16)).toBe(atlas.meta.size.w);
  expect(png.readUInt32BE(20)).toBe(atlas.meta.size.h);
  expect(atlas.meta.size.w).toBeLessThanOrEqual(frame.frame.w + 4);
});
