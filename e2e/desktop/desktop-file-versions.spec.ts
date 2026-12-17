import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { closeDesktop, launchDesktop } from './launch';

// Semver (spec 2026-12-12-semver-versioning): saving over a file that opening upgraded across a
// major keeps one copy of the old file; Help > About Savig shows the versions.

test('the first save over an upgraded file keeps a .v12 copy, once', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'savig-versions-'));
  const file = path.join(dir, 'Film.savig');
  const project = {
    meta: { name: 'Film', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 12 },
    assets: [], objects: [], audioClips: [],
  };
  const original = zipSync({ 'project.json': strToU8(JSON.stringify(project)) });
  writeFileSync(file, original);
  const backup = path.join(dir, 'Film.v12.savig');

  const { app, page } = await launchDesktop();
  try {
    await app.evaluate(({ dialog }, f) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as typeof dialog.showOpenDialog;
      dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox;
    }, file);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page).toHaveTitle('Film — Savig');
    await expect(page.getByRole('status')).toContainText('Upgraded from file format 12.0.0');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(backup)).toBe(true);
    expect(Buffer.compare(readFileSync(backup), Buffer.from(original))).toBe(0);
    await expect(page.getByRole('status')).toContainText('Kept a copy of the format 12.0.0 file as Film.v12.savig.');
    const saved = JSON.parse(strFromU8(unzipSync(new Uint8Array(readFileSync(file)))['project.json'])) as { meta: Record<string, unknown> };
    expect(saved.meta).toMatchObject({ version: 13, format: '13.15.0', savedWith: '1.0.0' });

    // A second save writes in place and leaves the backup alone.
    writeFileSync(backup, 'marker');
    writeFileSync(file, 'stale');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => readFileSync(file).subarray(0, 2).toString()).toBe('PK');
    expect(readFileSync(backup, 'utf8')).toBe('marker');
  } finally {
    await closeDesktop(app);
  }
});

test('Help > About Savig shows the app and file format versions', async () => {
  const { app, page } = await launchDesktop();
  try {
    await expect.poll(() => app.evaluate(({ Menu }) => !!Menu.getApplicationMenu()?.items.find((i) => i.role === 'help'))).toBe(true);
    await app.evaluate(({ Menu, BrowserWindow }) => {
      const help = Menu.getApplicationMenu()!.items.find((i) => i.role === 'help')!;
      help.submenu!.items.find((i) => i.label === 'About Savig')!.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never);
    });
    const about = page.getByRole('dialog', { name: 'About Savig' });
    await expect(about).toContainText('Savig 1.0.0');
    await expect(about).toContainText('File format 13.15.0');
  } finally {
    await closeDesktop(app);
  }
});
