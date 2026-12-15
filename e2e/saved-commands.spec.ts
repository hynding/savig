import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// Saved commands and the shortcut editor (roadmap 17 slice 7, spec 2026-12-15-saved-commands-design):
// save a History step as a command, give it a shortcut, run it; rebind a built-in command.

function savig(): number[] {
  const base = { x: 40, y: 40, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };
  const project = {
    meta: { name: 'Macros', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.3.0' },
    assets: [{ id: 'box', kind: 'vector', name: 'Box', shapeType: 'rect', style: { fill: '#ff0000', stroke: 'none', strokeWidth: 0 } }],
    objects: [{ id: 'rect', name: 'Box', assetId: 'box', zOrder: 0, base, anchorX: 0, anchorY: 0, tracks: { width: [{ time: 0, value: 60, easing: 'linear' }], height: [{ time: 0, value: 40, easing: 'linear' }] } }],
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

test('save a History step as a command, bind it to F9, run it; rebind Duplicate', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Macros.savig', savig());
  await expect(page).toHaveTitle('Macros — Savig');
  const objects = page.locator('section[aria-label="Stage"] [data-savig-object]');
  await expect(objects).toHaveCount(1);
  await page.locator('[aria-label="Layers"]').getByText('Box', { exact: true }).click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect(objects).toHaveCount(2);

  // History panel: pick the Duplicate step and save it.
  await page.getByTestId('history-toggle').click();
  await page.getByRole('button', { name: 'Save steps as command' }).click();
  await page.getByRole('checkbox', { name: /Duplicate/ }).check();
  await page.getByLabel('Command name').fill('Clone');
  await page.getByTestId('history-panel').getByRole('button', { name: 'Save 1' }).click();

  // Shortcut editor: give Clone F9.
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet.getByText('Saved commands')).toBeVisible();
  await sheet.getByRole('button', { name: 'Change shortcut for Clone' }).click();
  await page.keyboard.press('F9');
  await expect(sheet.getByRole('button', { name: 'Change shortcut for Clone' })).toHaveText('F9');

  // Rebind Duplicate to Mod+J (Mod+D then does nothing).
  await sheet.getByLabel('Filter shortcuts').fill('duplicate');
  await sheet.getByRole('button', { name: 'Change shortcut for Duplicate', exact: true }).click();
  await page.keyboard.press('ControlOrMeta+j');
  await expect(sheet.getByTestId('shortcut-edit.duplicate')).toContainText('(changed)');
  await sheet.getByRole('button', { name: 'Close' }).click();

  await page.keyboard.press('F9');
  await expect(objects).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+j');
  await expect(objects).toHaveCount(4);
  // The saved command was one undo step.
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(objects).toHaveCount(2);

  // Both survive a reload (stored per user).
  await page.reload();
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByRole('button', { name: 'Change shortcut for Clone' })).toHaveText('F9');
});
