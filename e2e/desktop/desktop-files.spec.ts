import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDesktop, launchDesktop } from './launch';

// Native dialogs can't be clicked by Playwright, so each test answers them from the main process
// by replacing dialog.showSaveDialog / showOpenDialog / showMessageBox with canned answers.

test('Save and Open go through native dialogs and real files', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'savig-desktop-'));
  const file = path.join(dir, 'Film.savig');
  const { app, page } = await launchDesktop();
  try {
    await app.evaluate(({ dialog }, filePath) => {
      const g = globalThis as unknown as { saveOpts?: unknown };
      dialog.showSaveDialog = (async (_win: unknown, opts: unknown) => {
        g.saveOpts = opts;
        return { canceled: false, filePath };
      }) as typeof dialog.showSaveDialog;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [filePath] })) as typeof dialog.showOpenDialog;
      dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox;
    }, file);

    await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
    const stage = page.locator('section[aria-label="Stage"] svg').first();
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 180, { steps: 4 });
    await page.mouse.up();
    // Unsaved edits show in the window title; Electron mirrors document.title onto the window.
    await expect(page).toHaveTitle(/ — Edited — Savig$/);

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(file)).toBe(true);
    await expect(page).toHaveTitle('Film — Savig');
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())).toBe('Film — Savig');
    expect(readFileSync(file).subarray(0, 2).toString()).toBe('PK'); // a .savig is a zip
    const saveOpts = await app.evaluate(() => (globalThis as unknown as { saveOpts: { defaultPath: string; filters: { extensions: string[] }[] } }).saveOpts);
    expect(saveOpts.defaultPath.endsWith('.savig')).toBe(true);
    expect(saveOpts.filters[0].extensions).toEqual(['savig']);

    // New opens a tab (the saved document stays in the first), then Open reads the file back into it.
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await expect(page.locator('[data-savig-object]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.locator('[data-savig-object]')).toHaveCount(1);
    await expect(page).toHaveTitle('Film — Savig'); // opened from a file: no unsaved changes
  } finally {
    await closeDesktop(app);
  }
});

test('New with unsaved changes opens a new tab without asking; the drawing stays in its tab', async () => {
  const { app, page } = await launchDesktop();
  try {
    await app.evaluate(({ dialog }) => {
      const g = globalThis as unknown as { asked?: string[] };
      g.asked = [];
      dialog.showMessageBox = (async (_w: unknown, opts: { message: string; buttons: string[] }) => {
        g.asked!.push(`${opts.message} [${opts.buttons.join('|')}]`);
        return { response: 2, checkboxChecked: false };
      }) as unknown as typeof dialog.showMessageBox;
    });
    await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
    const stage = page.locator('section[aria-label="Stage"] svg').first();
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + 80, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 160, { steps: 4 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const tabs = page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await expect(page.locator('[data-savig-object]')).toHaveCount(0);
    expect(await app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)).toEqual([]);
    await tabs.first().click();
    await expect(page.locator('[data-savig-object]')).toHaveCount(1);
  } finally {
    await closeDesktop(app);
  }
});
