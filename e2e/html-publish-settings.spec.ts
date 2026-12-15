import { test, expect } from '@playwright/test';
import { unzipSync } from 'fflate';

/** HTML publish settings (roadmap 17, spec 2026-12-15-html-publish-settings): the Export HTML
 *  dialog stores its settings in the document (one undo step) and writes them into the zip. */
test('Export HTML applies publish settings and keeps them for next time', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __saved?: { name?: string; chunks: Uint8Array[] }[]; showSaveFilePicker?: unknown };
    w.__saved = [];
    w.showSaveFilePicker = async (o: { suggestedName?: string }) => {
      const entry = { name: o?.suggestedName, chunks: [] as Uint8Array[] };
      w.__saved!.push(entry);
      return { createWritable: async () => ({ write: async (c: Uint8Array | Blob) => void entry.chunks.push(c instanceof Blob ? new Uint8Array(await c.arrayBuffer()) : c), close: async () => {} }) };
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

  const saved = async (k: number) => {
    await expect.poll(async () => page.evaluate((i) => (window as unknown as { __saved: { chunks: unknown[] }[] }).__saved[i]?.chunks.length ?? 0, k), { timeout: 30_000 }).toBeGreaterThan(0);
    const bytes = await page.evaluate((i) => (window as unknown as { __saved: { chunks: Uint8Array[] }[] }).__saved[i].chunks.flatMap((c) => Array.from(c)), k);
    return unzipSync(new Uint8Array(bytes));
  };
  const open = async () => {
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByLabel('Command search').fill('Export HTML (Publish Settings)');
    await palette.getByLabel('Command search').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Export video' });
    await expect(dialog.getByRole('heading', { name: 'Export HTML' })).toBeVisible();
    return dialog;
  };

  let dialog = await open();
  await expect(dialog.getByLabel('Frames per second')).toHaveCount(0);
  await dialog.getByLabel('Scale').selectOption('fill');
  await dialog.getByLabel('Autoplay').uncheck();
  await dialog.getByLabel('Loop').selectOption('off');
  await dialog.getByLabel('Preloader').check();
  await dialog.getByLabel('Page title').fill('My <banner>');
  await dialog.getByLabel('Separate data files').check();
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const files = await saved(0);
  expect(Object.keys(files).sort()).toEqual(expect.arrayContaining(['index.html', 'savig-runtime.js', 'savig-project.json']));
  const html = new TextDecoder().decode(files['index.html']);
  expect(html).toContain('preserveAspectRatio="xMidYMid slice"');
  expect(html).toContain('autoplay: false');
  expect(html).toContain('loop: false');
  expect(html).toContain('id="savig-loader"');
  expect(html).toContain('<title>My &lt;banner&gt;</title>');
  expect(html).toContain('savig-project.json');

  // The settings were saved in the document and come back the next time.
  dialog = await open();
  await expect(dialog.getByLabel('Scale')).toHaveValue('fill');
  await expect(dialog.getByLabel('Autoplay')).not.toBeChecked();
  await expect(dialog.getByLabel('Page title')).toHaveValue('My <banner>');
  await dialog.getByRole('button', { name: 'Close' }).click();
  // One undo removes them.
  await page.keyboard.press('Control+z');
  dialog = await open();
  await expect(dialog.getByLabel('Scale')).toHaveValue('fit');
});
