import { test, expect } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdtempSync, readFileSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDesktop, launchDesktop } from './launch';

// A real project file from the demos (apps/react/public): opening it proves the whole read path.
const DEMO = fileURLToPath(new URL('../../apps/react/public/stick.savig', import.meta.url));
const tmp = () => mkdtempSync(path.join(tmpdir(), 'savig-docs-'));

async function drawRect(page: Page, at = 100): Promise<void> {
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const box = (await page.locator('section[aria-label="Stage"] svg').first().boundingBox())!;
  await page.mouse.move(box.x + at, box.y + at);
  await page.mouse.down();
  await page.mouse.move(box.x + at + 60, box.y + at + 50, { steps: 4 });
  await page.mouse.up();
}

/** Answer native dialogs from the main process; counts each kind. */
async function stubDialogs(app: ElectronApplication, opts: { savePath?: string; messageResponse?: number }): Promise<void> {
  await app.evaluate(({ dialog }, o) => {
    const g = globalThis as unknown as { calls: Record<string, number>; messageResponse: number };
    g.calls = { save: 0, open: 0, message: 0 };
    g.messageResponse = o.messageResponse ?? 0;
    dialog.showSaveDialog = (async () => {
      g.calls.save++;
      return { canceled: !o.savePath, filePath: o.savePath };
    }) as unknown as typeof dialog.showSaveDialog;
    dialog.showMessageBox = (async () => {
      g.calls.message++;
      return { response: g.messageResponse, checkboxChecked: false };
    }) as unknown as typeof dialog.showMessageBox;
  }, opts);
}
const calls = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { calls: Record<string, number> }).calls);
const setMessageResponse = (app: ElectronApplication, r: number) =>
  app.evaluate((_e, v) => { (globalThis as unknown as { messageResponse: number }).messageResponse = v; }, r);

test('Save writes in place once the document has a file; Save As always asks', async () => {
  const dir = tmp();
  const file = path.join(dir, 'Film.savig');
  const { app, page } = await launchDesktop();
  try {
    await stubDialogs(app, { savePath: file });
    await drawRect(page);
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => calls(app).then((c) => c.save)).toBe(1);
    await expect(page).toHaveTitle('Film — Savig');
    const firstSize = statSync(file).size;

    await drawRect(page, 220);
    await expect(page).toHaveTitle('Film — Edited — Savig');
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page).toHaveTitle('Film — Savig');
    expect((await calls(app)).save).toBe(1); // no dialog the second time
    expect(statSync(file).size).toBeGreaterThan(firstSize);

    const copy = path.join(dir, 'Copy.savig');
    await stubDialogs(app, { savePath: copy });
    await page.keyboard.press('ControlOrMeta+Alt+s');
    await expect(page).toHaveTitle('Copy — Savig');
    expect((await calls(app)).save).toBe(1);
  } finally {
    await closeDesktop(app);
  }
});

test('a .savig on the command line opens at launch, clean', async () => {
  const dir = tmp();
  const file = path.join(dir, 'Stick.savig');
  copyFileSync(DEMO, file);
  const { app, page } = await launchDesktop({}, [file]);
  try {
    await expect(page).toHaveTitle('Stick — Savig');
    await expect(page.locator('[data-savig-object]').first()).toBeVisible();
  } finally {
    await closeDesktop(app);
  }
});

test('a file opened while running opens in its own tab, keeping unsaved work', async () => {
  const dir = tmp();
  const file = path.join(dir, 'Stick.savig');
  copyFileSync(DEMO, file);
  const { app, page } = await launchDesktop();
  try {
    await stubDialogs(app, { messageResponse: 2 }); // Cancel, if anything asked
    await drawRect(page);
    await app.evaluate(({ app: a }, p) => { a.emit('open-file', { preventDefault() {} }, p); }, file);
    await expect(page).toHaveTitle('Stick — Savig');
    expect(await calls(app).then((c) => c.message)).toBe(0); // nothing to ask: nothing is replaced
    const tabs = page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab');
    await expect(tabs).toHaveCount(2);
    await tabs.first().click();
    await expect(page).toHaveTitle(/ — Edited — Savig$/); // the drawing is still there, unsaved
  } finally {
    await closeDesktop(app);
  }
});

test('closing with unsaved changes asks; Cancel keeps the window, Don\'t Save closes it', async () => {
  const { app, page } = await launchDesktop();
  await stubDialogs(app, { messageResponse: 2 });
  await drawRect(page);
  await expect(page).toHaveTitle(/ — Edited — Savig$/);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await expect.poll(() => calls(app).then((c) => c.message)).toBe(1);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);

  await setMessageResponse(app, 1);
  const closed = page.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await closed;
  await closeDesktop(app);
});

test('dropping a .savig on the Stage opens it', async () => {
  const { app, page } = await launchDesktop();
  try {
    await expect(page).not.toHaveTitle(/Edited/); // a fresh launch has nothing unsaved
    const bytes = [...readFileSync(DEMO)];
    await page.locator('section[aria-label="Stage"] svg').first().evaluate((el, data) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(data)], 'Dropped.savig', { type: 'application/zip' }));
      const r = el.getBoundingClientRect();
      for (const type of ['dragover', 'drop']) {
        el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + 50, clientY: r.y + 50 }));
      }
    }, bytes);
    await expect(page).toHaveTitle('Dropped — Savig');
  } finally {
    await closeDesktop(app);
  }
});

test('Save in place is refused for a path the session never opened', async () => {
  const dir = tmp();
  const target = path.join(dir, 'secret.txt');
  writeFileSync(target, 'keep');
  const { app, page } = await launchDesktop();
  try {
    const err = await page.evaluate(async (p) => {
      try {
        await window.savigDesktop!.saveFileTo({ path: p, bytes: new Uint8Array([1, 2, 3]) });
        return null;
      } catch (e) {
        return String(e);
      }
    }, target);
    expect(err).toContain('not a file this session opened or saved');
    expect(readFileSync(target, 'utf8')).toBe('keep');
  } finally {
    await closeDesktop(app);
  }
});
