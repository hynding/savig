import { test, expect, type Page } from '@playwright/test';

/** APNG and animated WebP export (roadmap 17, spec 2026-12-15-apng-webp-export): a rect in scene 1
 *  and an empty scene 2 give two distinct frames. The saved files are decoded by the browser's own
 *  image decoder: two frames, transparent background, the rect opaque in frame 1 only. */
async function setup(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __savedChunks?: Uint8Array[]; __savedName?: string; showSaveFilePicker?: unknown };
    w.__savedChunks = [];
    w.showSaveFilePicker = async (o: { suggestedName?: string }) => {
      w.__savedName = o?.suggestedName;
      return { createWritable: async () => ({ write: async (c: Uint8Array) => void w.__savedChunks!.push(c), close: async () => {} }) };
    };
  });
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const tools = page.getByRole('group', { name: 'Tools' });
  const box = (await stage.locator('svg').first().boundingBox())!;
  await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 160);
  await page.mouse.up();
  await tools.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: 'Add scene' }).click();
  await page.getByLabel('Scene duration').nth(0).fill('0.5');
  await page.getByLabel('Scene duration').nth(1).fill('0.5');
  await page.getByLabel('Scene duration').nth(1).press('Enter');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function exportVia(page: Page, command: string, heading: string) {
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill(command);
  await palette.getByLabel('Command search').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Export video' });
  await expect(dialog.getByRole('heading', { name: heading })).toBeVisible();
  await expect(dialog.getByLabel('Transparent background')).toBeChecked();
  await expect(dialog.getByLabel('Loop forever')).toBeChecked();
  await dialog.getByLabel('Frames per second').fill('8');
  await dialog.getByLabel('Width').fill('160');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __savedChunks: Uint8Array[] }).__savedChunks.length), { timeout: 60_000 })
    .toBeGreaterThan(0);
  await expect(dialog).not.toBeVisible();
  const bytes = await page.evaluate(() => (window as unknown as { __savedChunks: Uint8Array[] }).__savedChunks.flatMap((c) => Array.from(c)));
  const name = await page.evaluate(() => (window as unknown as { __savedName?: string }).__savedName);
  return { bytes, name };
}

/** Decode every frame with ImageDecoder: per frame the alpha at a corner and at the rect's middle. */
async function decode(page: Page, bytes: number[], type: string) {
  return page.evaluate(
    async ({ arr, type }) => {
      const D = (window as unknown as { ImageDecoder: new (o: { data: Uint8Array; type: string }) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } }; decode: (o: { frameIndex: number }) => Promise<{ image: VideoFrame }> } }).ImageDecoder;
      const dec = new D({ data: new Uint8Array(arr), type });
      await dec.tracks.ready;
      const n = dec.tracks.selectedTrack.frameCount;
      const out: { w: number; corner: number; middle: number; duration: number | null }[] = [];
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        const c = document.createElement('canvas');
        c.width = image.displayWidth;
        c.height = image.displayHeight;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const at = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
        out.push({ w: c.width, corner: at(2, 2), middle: at(Math.round(c.width * 0.15), Math.round(c.height * 0.2)), duration: image.duration });
        image.close();
      }
      return out;
    },
    { arr: bytes, type },
  );
}

test('Export Animated PNG saves a lossless, transparent APNG', async ({ page }) => {
  await setup(page);
  const { bytes, name } = await exportVia(page, 'Export Animated PNG', 'Export APNG');
  expect(name).toMatch(/\.png$/);
  expect(String.fromCharCode(...bytes.slice(1, 4))).toBe('PNG');
  const frames = await decode(page, bytes, 'image/png');
  expect(frames).toHaveLength(2);
  expect(frames[0]).toMatchObject({ w: 160, corner: 0, middle: 255 });
  expect(frames[1]).toMatchObject({ corner: 0, middle: 0 });
});

test('Export Animated WebP saves a lossless, transparent animated WebP', async ({ page }) => {
  await setup(page);
  const { bytes, name } = await exportVia(page, 'Export Animated WebP', 'Export Animated WebP');
  expect(name).toMatch(/\.webp$/);
  expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WEBP');
  const frames = await decode(page, bytes, 'image/webp');
  expect(frames).toHaveLength(2);
  expect(frames[0]).toMatchObject({ w: 160, corner: 0, middle: 255 });
  expect(frames[1]).toMatchObject({ corner: 0, middle: 0 });
});
