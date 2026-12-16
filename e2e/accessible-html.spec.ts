import { test, expect } from '@playwright/test';
import { unzipSync } from 'fflate';

/** Accessible published HTML (roadmap 19): Inspector names reach screen readers on the exported
 *  page, with the page description and the reduced-motion choice. */
test('an accessible name and page description reach the published page', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __saved?: { chunks: Uint8Array[] }[]; showSaveFilePicker?: unknown };
    w.__saved = [];
    w.showSaveFilePicker = async () => {
      const entry = { chunks: [] as Uint8Array[] };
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

  const section = page.getByTestId('inspector-accessibility');
  await section.getByLabel('Accessible name').fill('Red box');
  await section.getByLabel('Accessible name').press('Enter');
  await section.getByLabel('Accessible description').fill('A plain red rectangle');
  await section.getByLabel('Accessible description').press('Enter');
  await expect(section.getByLabel('Accessible name')).toHaveValue('Red box');

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('Export HTML (Publish Settings)');
  await palette.getByLabel('Command search').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Export video' });
  await dialog.getByLabel('Page title').fill('Box demo');
  await dialog.getByLabel('Page description').fill('One red box on a dark page');
  await dialog.getByLabel('Reduced motion').selectOption('pause');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog).not.toBeVisible();

  await expect.poll(async () => page.evaluate(() => (window as unknown as { __saved: { chunks: unknown[] }[] }).__saved[0]?.chunks.length ?? 0), { timeout: 30_000 }).toBeGreaterThan(0);
  const bytes = await page.evaluate(() => (window as unknown as { __saved: { chunks: Uint8Array[] }[] }).__saved[0].chunks.flatMap((c) => Array.from(c)));
  const files = unzipSync(new Uint8Array(bytes));
  const html = new TextDecoder().decode(files['index.html']);
  const runtime = new TextDecoder().decode(files['savig-runtime.js']);
  expect(html).toContain("reducedMotion: 'pause'");

  // Open the page as a visitor who asks for reduced motion.
  const visitor = await page.context().newPage();
  await visitor.emulateMedia({ reducedMotion: 'reduce' });
  await visitor.setContent(html.replace('<script src="savig-runtime.js"></script>', () => `<script>${runtime}</script>`));
  const svg = visitor.locator('svg').first();
  await expect(svg).toHaveAttribute('aria-label', 'Box demo');
  await expect(svg).toHaveAttribute('role', 'img');
  const desc = await svg.getAttribute('aria-describedby');
  await expect(visitor.locator(`[id="${desc}"]`)).toHaveText('One red box on a dark page');
  const named = visitor.locator('[aria-label="Red box"]');
  await expect(named).toHaveAttribute('role', 'img');
  await visitor.close();
});
