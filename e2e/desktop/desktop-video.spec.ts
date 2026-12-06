// Roadmap 14 slices 8-9: video export through the app's native ffmpeg. The container's system
// ffmpeg stands in for the bundled LGPL build (it is found on PATH).
import { test, expect } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDesktop, launchDesktop } from './launch';

async function stubSaveDialog(app: ElectronApplication, file: string): Promise<void> {
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as unknown as typeof dialog.showSaveDialog;
  }, file);
}

async function openVideoDialog(app: ElectronApplication, page: Page) {
  const box = (await page.locator('section[aria-label="Stage"] svg').first().boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 100, { steps: 4 });
  await page.mouse.up();
  // Two 1 s scenes give a 2 s project (a lone scene shows no duration field).
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: 'Add scene' }).click();
  await page.getByLabel('Scene duration').nth(0).fill('1');
  await page.getByLabel('Scene duration').nth(1).fill('1');
  // File > Export Video… from the native menu bar.
  await expect.poll(() => app.evaluate(({ Menu }) => !!Menu.getApplicationMenu()?.items.find((i) => i.label === 'File'))).toBe(true);
  await app.evaluate(({ Menu, BrowserWindow }) => {
    const item = Menu.getApplicationMenu()!.items.find((i) => i.label === 'File')!.submenu!.items.find((i) => /^Export Video/.test(i.label))!;
    item.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never);
  });
  const dialog = page.getByRole('dialog', { name: 'Export video' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Frames per second').fill('12');
  await dialog.getByLabel('Width').fill('320');
  return dialog;
}

const videoJobs = () => readdirSync(tmpdir()).filter((n) => n.startsWith('savig-video-'));

test('MP4 export runs on the native ffmpeg and cleans up its work folder', async () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'savig-mp4-')), 'Native.mp4');
  const before = new Set(videoJobs());
  const { app, page } = await launchDesktop();
  try {
    await stubSaveDialog(app, out);
    const dialog = await openVideoDialog(app, page);
    await expect(dialog.getByTestId('video-encoder-note')).toHaveText(/^Native encoder: H\.264 \(/);
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await expect.poll(() => existsSync(out), { timeout: 60_000 }).toBe(true);
    const bytes = readFileSync(out);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(bytes.subarray(4, 8).toString('ascii')).toBe('ftyp');
    await expect(page.getByRole('status').getByText('Exported Native.mp4')).toBeVisible();
    await expect.poll(() => videoJobs().filter((n) => !before.has(n))).toEqual([]);
  } finally {
    await closeDesktop(app);
  }
});

test('WebM is available on the native ffmpeg and writes a real WebM file', async () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'savig-webm-')), 'Native.webm');
  const { app, page } = await launchDesktop();
  try {
    await stubSaveDialog(app, out);
    const dialog = await openVideoDialog(app, page);
    await expect(dialog.getByTestId('webm-disabled-note')).toHaveCount(0);
    await dialog.getByLabel('Format').selectOption('webm');
    await expect(dialog.getByTestId('video-encoder-note')).toHaveText('Native encoder: VP9 (libvpx)');
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await expect.poll(() => existsSync(out), { timeout: 60_000 }).toBe(true);
    // EBML magic: every WebM (Matroska) file starts 1A 45 DF A3.
    expect(readFileSync(out).subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  } finally {
    await closeDesktop(app);
  }
});

test('without a native ffmpeg, MP4 export falls back to the in-browser encoder', async () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'savig-mp4-')), 'Wasm.mp4');
  const { app, page } = await launchDesktop({ SAVIG_FFMPEG_PATH: path.join(tmpdir(), 'no-such-ffmpeg') });
  try {
    await stubSaveDialog(app, out);
    const dialog = await openVideoDialog(app, page);
    await expect(dialog.getByTestId('video-encoder-note')).toHaveCount(0);
    await expect(dialog.locator('option[value="webm"]')).toHaveAttribute('disabled', '');
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await expect.poll(() => existsSync(out), { timeout: 120_000 }).toBe(true);
    expect(readFileSync(out).subarray(4, 8).toString('ascii')).toBe('ftyp');
  } finally {
    await closeDesktop(app);
  }
});
