import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// Semver file formats (spec 2026-12-12-semver-versioning): opening reports upgrades and newer
// minors, refuses newer majors, and Help > About shows the versions.

function savig(meta: Record<string, unknown>): number[] {
  const project = {
    meta: { name: 'Versioned', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, ...meta },
    assets: [],
    objects: [],
    audioClips: [],
  };
  return [...zipSync({ 'project.json': strToU8(JSON.stringify(project)) })];
}

async function drop(page: Page, name: string, bytes: number[]): Promise<void> {
  const stage = page.locator('section[aria-label="Stage"] svg').first();
  await stage.waitFor();
  await stage.evaluate(
    (el, { name, data }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(data)], name, { type: 'application/zip' }));
      const r = el.getBoundingClientRect();
      for (const type of ['dragover', 'drop']) {
        el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + 50, clientY: r.y + 50 }));
      }
    },
    { name, data: bytes },
  );
}

async function openAbout(page: Page) {
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('About Savig');
  await palette.getByLabel('Command search').press('Enter');
  const about = page.getByRole('dialog', { name: 'About Savig' });
  await expect(about).toBeVisible();
  return about;
}

test('a format 12 file opens upgraded, with a notice, and About describes it', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Old.savig', savig({ version: 12 }));
  await expect(page).toHaveTitle('Old — Savig');
  await expect(page.getByRole('status')).toContainText('Upgraded from file format 12.0.0 to 13.17.0');

  const about = await openAbout(page);
  await expect(about).toContainText('Savig 1.0.0');
  await expect(about).toContainText('File format 13.17.0');
  await expect(about).toContainText('Old.savig: format 12.0.0, saved before Savig 1.0. Upgraded to 13.17.0 on open; not saved yet.');
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
});

test('a newer minor opens with a warning; a newer major is refused and keeps the current document', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Newer.savig', savig({ version: 13, format: '13.18.0', savedWith: '1.7.2' }));
  await expect(page).toHaveTitle('Newer — Savig');
  await expect(page.getByRole('status')).toContainText('This file uses format 13.18.0 (saved by Savig 1.7.2), newer than this Savig (1.0.0)');

  await drop(page, 'Future.savig', savig({ version: 14, format: '14.0.0', savedWith: '2.0.0' }));
  await expect(page.getByRole('status')).toContainText('This file was saved by Savig 2.0.0 (file format 14.0.0). This version of Savig (1.0.0) opens format 13 and older.');
  await expect(page).toHaveTitle('Newer — Savig');
});
