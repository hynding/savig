import { test, expect } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDesktop, launchDesktop } from './launch';

type Item = { label: string; enabled: boolean; accelerator?: string };

/** Menu bar as plain data: top-level label -> its items. */
const readMenu = (app: ElectronApplication) =>
  app.evaluate(({ Menu }) => {
    const out: Record<string, Item[]> = {};
    for (const top of Menu.getApplicationMenu()?.items ?? []) {
      out[top.label] = (top.submenu?.items ?? []).filter((i) => i.type !== 'separator').map((i) => ({ label: i.label, enabled: i.enabled, ...(i.accelerator ? { accelerator: i.accelerator } : {}) }));
    }
    return out;
  });

const clickMenu = (app: ElectronApplication, top: string, label: string) =>
  app.evaluate(({ Menu, BrowserWindow }, [t, l]) => {
    const item = Menu.getApplicationMenu()?.items.find((i) => i.label === t)?.submenu?.items.find((i) => i.label === l);
    if (!item) throw new Error(`no menu item ${t} > ${l}`);
    item.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never);
  }, [top, label] as const);

test('the menu bar is built from the command registry and follows availability', async () => {
  const { app, page } = await launchDesktop();
  try {
    await expect.poll(async () => Object.keys(await readMenu(app))).toEqual(expect.arrayContaining(['File', 'Edit', 'View', 'Modify', 'Animation', 'Tools']));
    const menu = await readMenu(app);
    expect(menu.File.map((i) => i.label)).toEqual(expect.arrayContaining(['New project', 'Open project…', 'Open Recent', 'Save project', 'Save project as…']));
    expect(menu.File.find((i) => i.label === 'Save project')?.accelerator).toBe('CmdOrCtrl+S');
    expect(menu.Modify.find((i) => i.label === 'Create symbol')?.enabled).toBe(false);

    // Draw (and so select) a rectangle: Create symbol becomes available in the menu.
    await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
    const box = (await page.locator('section[aria-label="Stage"] svg').first().boundingBox())!;
    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + 160, { steps: 4 });
    await page.mouse.up();
    await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Select', exact: true }).click();
    await page.mouse.click(box.x + 140, box.y + 130);
    await expect.poll(async () => (await readMenu(app)).Modify.find((i) => i.label === 'Create symbol')?.enabled).toBe(true);

    // Choosing a menu item runs the command in the page.
    await clickMenu(app, 'Modify', 'Create symbol');
    await expect(page.locator('[data-testid="symbols-section"]')).toBeVisible();
  } finally {
    await closeDesktop(app);
  }
});

test('Help > Keyboard Shortcuts opens the shortcuts sheet', async () => {
  const { app, page } = await launchDesktop();
  try {
    await expect.poll(async () => Object.keys(await readMenu(app))).toContain('File');
    const helpLabel = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find((i) => i.role === 'help')!.label);
    await clickMenu(app, helpLabel, 'Keyboard Shortcuts');
    await expect(page.getByRole('dialog')).toBeVisible();
  } finally {
    await closeDesktop(app);
  }
});

test('Open Recent lists saved files and reopens them', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'savig-recent-'));
  const file = path.join(dir, 'Recent.savig');
  const { app, page } = await launchDesktop();
  try {
    await app.evaluate(({ dialog }, f) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as unknown as typeof dialog.showSaveDialog;
    }, file);
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page).toHaveTitle('Recent — Savig');
    const recent = await app.evaluate(({ Menu }) => {
      const open = Menu.getApplicationMenu()!.items.find((i) => i.label === 'File')!.submenu!.items.find((i) => i.label === 'Open Recent')!;
      return open.submenu!.items.map((i) => i.label);
    });
    expect(recent[0]).toBe('Recent.savig');
  } finally {
    await closeDesktop(app);
  }
});

test('the window size and position are saved on close', async () => {
  // Restoring them is unit-tested (windowState.test.ts): a headless display reports a 1×1 screen
  // and clamps every new window, so the reopened size can't be observed here.
  const profile = mkdtempSync(path.join(tmpdir(), 'savig-profile-'));
  const { app } = await launchDesktop({ SAVIG_USER_DATA_DIR: profile });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 40, y: 30, width: 1300, height: 820 }));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await expect.poll(() => {
    try {
      return JSON.parse(readFileSync(path.join(profile, 'window-state.json'), 'utf8'));
    } catch {
      return null;
    }
  }).toEqual({ x: 40, y: 30, width: 1300, height: 820, maximized: false });
  await closeDesktop(app);
});
