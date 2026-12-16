import { test, expect } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDesktop, launchDesktop } from './launch';

const tmp = (p: string) => mkdtempSync(path.join(tmpdir(), p));

async function drawRect(page: Page, at = 100): Promise<void> {
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const box = (await page.locator('section[aria-label="Stage"] svg').first().boundingBox())!;
  await page.mouse.move(box.x + at, box.y + at);
  await page.mouse.down();
  await page.mouse.move(box.x + at + 60, box.y + at + 50, { steps: 4 });
  await page.mouse.up();
}

const draftExists = (profile: string) => existsSync(path.join(profile, 'recovery', 'draft.savig'));

/** Kill the app the way a crash would: no close prompt, no final save. */
const crash = (app: ElectronApplication) => closeDesktop(app);

test('an untitled document comes back after a crash, still unsaved', async () => {
  const profile = tmp('savig-profile-');
  const first = await launchDesktop({ SAVIG_USER_DATA_DIR: profile });
  await drawRect(first.page);
  await expect.poll(() => draftExists(profile), { timeout: 10_000 }).toBe(true);
  await first.page.waitForTimeout(300);
  await crash(first.app);

  const second = await launchDesktop({ SAVIG_USER_DATA_DIR: profile });
  try {
    await expect(second.page.locator('[data-savig-object]')).toHaveCount(1);
    await expect(second.page).toHaveTitle(/ — Edited — Savig$/);
  } finally {
    await closeDesktop(second.app);
  }
});

test('a saved document comes back attached to its file, and Save writes back in place', async () => {
  const profile = tmp('savig-profile-');
  const file = path.join(tmp('savig-docs-'), 'Film.savig');
  const first = await launchDesktop({ SAVIG_USER_DATA_DIR: profile });
  await first.app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as unknown as typeof dialog.showSaveDialog;
  }, file);
  await drawRect(first.page);
  await first.page.keyboard.press('ControlOrMeta+s');
  await expect(first.page).toHaveTitle('Film — Savig');
  await drawRect(first.page, 220);
  await expect(first.page).toHaveTitle('Film — Edited — Savig');
  await first.page.waitForTimeout(1800); // past the autosave debounce
  await crash(first.app);

  const second = await launchDesktop({ SAVIG_USER_DATA_DIR: profile });
  try {
    await expect(second.page).toHaveTitle('Film — Edited — Savig');
    await expect(second.page.locator('[data-savig-object]')).toHaveCount(2);
    await second.app.evaluate(({ dialog }) => {
      (globalThis as unknown as { asked: number }).asked = 0;
      dialog.showSaveDialog = (async () => {
        (globalThis as unknown as { asked: number }).asked++;
        return { canceled: true };
      }) as unknown as typeof dialog.showSaveDialog;
    });
    await second.page.keyboard.press('ControlOrMeta+s');
    await expect(second.page).toHaveTitle('Film — Savig');
    expect(await second.app.evaluate(() => (globalThis as unknown as { asked: number }).asked)).toBe(0);
  } finally {
    await closeDesktop(second.app);
  }
});

test('the last session reopens with every tab, each attached to its file (roadmap 19)', async () => {
  const profile = tmp('savig-profile-');
  const file = path.join(tmp('savig-docs-'), 'Film.savig');
  const first = await launchDesktop({ SAVIG_USER_DATA_DIR: profile });
  await first.app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as unknown as typeof dialog.showSaveDialog;
  }, file);
  await drawRect(first.page);
  await first.page.keyboard.press('ControlOrMeta+s');
  await expect(first.page).toHaveTitle('Film — Savig');
  // A second, unsaved document in front.
  const tabs = first.page.getByRole('tablist', { name: 'Open documents' });
  await first.page.keyboard.press('Control+k');
  const palette = first.page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('New tab');
  await palette.getByLabel('Command search').press('Enter');
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  await drawRect(first.page, 160);
  await first.page.waitForTimeout(1800); // past the autosave debounce
  await crash(first.app);

  const second = await launchDesktop({ SAVIG_USER_DATA_DIR: profile });
  try {
    const again = second.page.getByRole('tablist', { name: 'Open documents' });
    await expect(again.getByRole('tab')).toHaveCount(2);
    await expect(second.page).toHaveTitle(/ — Edited — Savig$/);
    // The background tab is still Film, saved and attached to its file.
    await again.getByRole('tab').first().click();
    await expect(second.page).toHaveTitle('Film — Savig');
  } finally {
    await closeDesktop(second.app);
  }
});

test('exports write straight to disk and offer to show the file', async () => {
  const out = path.join(tmp('savig-export-'), 'Frame.svg');
  const { app, page } = await launchDesktop();
  try {
    await app.evaluate(({ dialog, shell }, f) => {
      const g = globalThis as unknown as { revealed: string[]; defaultPath: string };
      g.revealed = [];
      dialog.showSaveDialog = (async (_w: unknown, o: { defaultPath: string }) => {
        g.defaultPath = o.defaultPath;
        return { canceled: false, filePath: f };
      }) as unknown as typeof dialog.showSaveDialog;
      shell.showItemInFolder = (p: string) => void g.revealed.push(p);
    }, out);
    await drawRect(page);
    await expect.poll(() => app.evaluate(({ Menu }) => !!Menu.getApplicationMenu()?.items.find((i) => i.label === 'File'))).toBe(true);
    await app.evaluate(({ Menu, BrowserWindow }) => {
      const item = Menu.getApplicationMenu()!.items.find((i) => i.label === 'File')!.submenu!.items.find((i) => /^Export SVG/.test(i.label))!;
      item.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never);
    });
    await expect.poll(() => existsSync(out)).toBe(true);
    const toast = page.getByRole('status').getByText('Exported Frame.svg');
    await expect(toast).toBeVisible();
    await page.getByRole('button', { name: /^Show in (Finder|Explorer|Folder)$/ }).click();
    expect(await app.evaluate(() => (globalThis as unknown as { revealed: string[] }).revealed)).toEqual([out]);
  } finally {
    await closeDesktop(app);
  }
});
