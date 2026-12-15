import { test, expect } from '@playwright/test';
import { unzipSync } from 'fflate';

/** Frame-sequence export (roadmap 17, spec 2026-12-15-frame-sequence-export): on the web the
 *  frames come as a zip with one image per frame in a `<stem>/` folder. */
test('Export Frame Sequence saves a zip of numbered PNG / JPEG / SVG frames', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __saved?: { name?: string; chunks: Uint8Array[] }[]; showSaveFilePicker?: unknown };
    w.__saved = [];
    w.showSaveFilePicker = async (o: { suggestedName?: string }) => {
      const entry = { name: o?.suggestedName, chunks: [] as Uint8Array[] };
      w.__saved!.push(entry);
      return { createWritable: async () => ({ write: async (c: Uint8Array) => void entry.chunks.push(c), close: async () => {} }) };
    };
  });
  await page.goto('/');
  const tools = page.getByRole('group', { name: 'Tools' });
  const box = (await page.locator('section[aria-label="Stage"] svg').first().boundingBox())!;
  await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 160);
  await page.mouse.up();
  await tools.getByRole('button', { name: 'Select', exact: true }).click();
  // Two 0.5 s scenes: a 1 s project.
  await page.getByRole('button', { name: 'Add scene' }).click();
  await page.getByLabel('Scene duration').nth(0).fill('0.5');
  await page.getByLabel('Scene duration').nth(1).fill('0.5');
  await page.getByLabel('Scene duration').nth(1).press('Enter');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  const saved = async (k: number) => {
    await expect.poll(async () => page.evaluate((i) => (window as unknown as { __saved: { chunks: unknown[] }[] }).__saved[i]?.chunks.length ?? 0, k), { timeout: 60_000 }).toBeGreaterThan(0);
    const { name, bytes } = await page.evaluate((i) => {
      const e = (window as unknown as { __saved: { name: string; chunks: Uint8Array[] }[] }).__saved[i];
      return { name: e.name, bytes: e.chunks.flatMap((c) => Array.from(c)) };
    }, k);
    return { name, files: unzipSync(new Uint8Array(bytes)) };
  };
  const open = async () => {
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByLabel('Command search').fill('Export Frame Sequence');
    await palette.getByLabel('Command search').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Export video' });
    await expect(dialog.getByRole('heading', { name: 'Export Frame Sequence' })).toBeVisible();
    return dialog;
  };

  // PNG, 4 fps over 1 s = 4 frames.
  let dialog = await open();
  await dialog.getByLabel('Frames per second').fill('4');
  await dialog.getByLabel('Width').fill('120');
  await expect(dialog.getByTestId('export-video-summary')).toContainText('4 frames');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const png = await saved(0);
  expect(png.name).toMatch(/-frames\.zip$/);
  const pngNames = Object.keys(png.files);
  expect(pngNames).toHaveLength(4);
  expect(pngNames[0]).toMatch(/\/.+_0001\.png$/);
  expect(Array.from(png.files[pngNames[0]].subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
  await expect(dialog).not.toBeVisible();

  // JPEG, only frame 2.
  dialog = await open();
  await dialog.getByLabel('Image format').selectOption('jpeg');
  await dialog.getByLabel('Frames per second').fill('4');
  await dialog.getByLabel('From frame').fill('2');
  await dialog.getByLabel('To frame').fill('2');
  await expect(dialog.getByTestId('export-video-summary')).toContainText('1 frames');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const jpg = await saved(1);
  const jpgNames = Object.keys(jpg.files);
  expect(jpgNames).toHaveLength(1);
  expect(jpgNames[0]).toMatch(/_0002\.jpg$/);
  expect(Array.from(jpg.files[jpgNames[0]].subarray(0, 2))).toEqual([0xff, 0xd8]);

  // SVG frames have no width field and are plain SVG markup.
  dialog = await open();
  await dialog.getByLabel('Image format').selectOption('svg');
  await expect(dialog.getByLabel('Width')).toHaveCount(0);
  await dialog.getByLabel('Frames per second').fill('4');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const svg = await saved(2);
  const first = new TextDecoder().decode(Object.values(svg.files)[0]);
  expect(first).toContain('<svg');
  expect(first).toContain('<rect');
});
