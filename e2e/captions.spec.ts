import { test, expect, type Page } from '@playwright/test';
import { pressFirstShortcut } from './util/keys';
import { unzipSync } from 'fflate';

/** Captions (roadmap 19, spec 2026-12-16-captions): File › Import Captions loads an SRT, the Stage
 *  shows the cue at the playhead, the exported HTML has a CC track, and undo takes it away. */
const SRT = '1\n00:00:00,000 --> 00:00:30,000\nHello from the captions\n';

async function runCommand(page: Page, title: string) {
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await pressFirstShortcut(page, 'Control+k', () => expect(palette).toBeVisible({ timeout: 1000 }));
  await palette.getByLabel('Command search').fill(title);
  await palette.getByLabel('Command search').press('Enter');
}

test('imported captions show on the Stage and in the published page', async ({ page }) => {
  await page.addInitScript((srt) => {
    const w = window as unknown as { __saved?: { chunks: Uint8Array[] }[]; showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
    w.__saved = [];
    w.showOpenFilePicker = async () => [{ getFile: async () => new File([srt], 'English.srt', { type: 'text/plain' }) }];
    w.showSaveFilePicker = async () => {
      const entry = { chunks: [] as Uint8Array[] };
      w.__saved!.push(entry);
      return { createWritable: async () => ({ write: async (c: Uint8Array | Blob) => void entry.chunks.push(c instanceof Blob ? new Uint8Array(await c.arrayBuffer()) : c), close: async () => {} }) };
    };
  }, SRT);
  await page.goto('/');
  await runCommand(page, 'Import Captions');
  await expect(page.getByText('Imported 1 caption (English).')).toBeVisible();
  const caption = page.getByTestId('stage-caption');
  await expect(caption).toHaveText('Hello from the captions');

  await runCommand(page, 'Toggle captions');
  await expect(caption).toHaveCount(0);
  await runCommand(page, 'Toggle captions');
  await expect(caption).toBeVisible();

  await runCommand(page, 'Export HTML (Publish Settings)');
  const dialog = page.getByRole('dialog', { name: 'Export video' });
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __saved: { chunks: unknown[] }[] }).__saved[0]?.chunks.length ?? 0), { timeout: 30_000 }).toBeGreaterThan(0);
  const bytes = await page.evaluate(() => (window as unknown as { __saved: { chunks: Uint8Array[] }[] }).__saved[0].chunks.flatMap((c) => Array.from(c)));
  const files = unzipSync(new Uint8Array(bytes));
  const html = new TextDecoder().decode(files['index.html']);
  const runtime = new TextDecoder().decode(files['savig-runtime.js']);
  const visitor = await page.context().newPage();
  await visitor.setContent(html.replace('<script src="savig-runtime.js"></script>', () => `<script>${runtime}</script>`));
  await expect(visitor.locator('.savig-cc')).toHaveText('Hello from the captions');
  const toggle = visitor.locator('.savig-cc-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(visitor.locator('.savig-cc')).toBeHidden();
  await visitor.close();

  await page.keyboard.press('Control+z');
  await expect(caption).toHaveCount(0);
});
