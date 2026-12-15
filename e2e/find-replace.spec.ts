import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// Find and Replace (roadmap 17 slice 5, spec 2026-12-15-find-replace-design): Mod+F opens the
// panel, Enter walks the hits (entering a symbol for the one inside it), Replace All is one undo.

function savig(): number[] {
  const base = { x: 40, y: 40, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };
  const project = {
    meta: { name: 'Find', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.3.0' },
    assets: [
      { id: 'ta', kind: 'text', name: 'Title', content: 'Hello cat, bye cat', fontSize: 24, fill: '#222222' },
      { id: 'tb', kind: 'text', name: 'Inner', content: 'A cat inside', fontSize: 18, fill: '#222222' },
      { id: 'box', kind: 'vector', name: 'Box', shapeType: 'rect', style: { fill: '#ff0000', stroke: 'none', strokeWidth: 0 } },
      { id: 'sym', kind: 'symbol', name: 'Card', objects: [{ id: 'inner', name: 'Inner', assetId: 'tb', zOrder: 0, base, anchorX: 0, anchorY: 0, tracks: {} }] },
    ],
    objects: [
      { id: 'title', name: 'Title', assetId: 'ta', zOrder: 0, base, anchorX: 0, anchorY: 0, tracks: {} },
      { id: 'rect', name: 'Box', assetId: 'box', zOrder: 1, base: { ...base, y: 150 }, anchorX: 0, anchorY: 0, tracks: { width: [{ time: 0, value: 60, easing: 'linear' }], height: [{ time: 0, value: 40, easing: 'linear' }] } },
      { id: 'card', name: 'Card', assetId: 'sym', zOrder: 2, base: { ...base, y: 250 }, anchorX: 0, anchorY: 0, tracks: {} },
    ],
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

test('Mod+F finds text across symbols, replaces all in one undo, and recolors', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Find.savig', savig());
  await expect(page).toHaveTitle('Find — Savig');
  await page.locator('section[aria-label="Stage"]').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+f');
  const panel = page.getByRole('dialog', { name: 'Find and replace' });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Find', { exact: true })).toBeFocused();
  await page.keyboard.type('cat');
  await expect(panel.getByTestId('find-status')).toHaveText('2 places, 3 matches');

  await page.keyboard.press('Enter');
  await expect(panel.getByTestId('find-status')).toHaveText('1 of 2 places, 3 matches');
  await page.keyboard.press('Enter');
  // The second hit is inside the Card symbol: the editor enters it.
  await expect(page.getByText('Card', { exact: true }).first()).toBeVisible();
  await expect(panel.getByTestId('find-status')).toHaveText('2 of 2 places, 3 matches');

  await panel.getByLabel('Replace with').fill('dog');
  await panel.getByRole('button', { name: 'Replace All' }).click();
  await expect(panel.getByTestId('find-status')).toHaveText('No matches');
  await page.locator('section[aria-label="Stage"]').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-savig-object="title"] text')).toHaveText('Hello dog, bye dog');

  // One undo restores both texts.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('[data-savig-object="title"] text')).toHaveText('Hello cat, bye cat');

  // Colors: find red, replace with blue.
  await page.keyboard.press('ControlOrMeta+f');
  await panel.getByLabel('Find in').selectOption('color');
  await panel.getByLabel('Find', { exact: true }).fill('#ff0000');
  await expect(panel.getByTestId('find-status')).toHaveText('1 place');
  await panel.getByLabel('Replace with').fill('#0000ff');
  await panel.getByRole('button', { name: 'Replace All' }).click();
  await expect(page.locator('[data-savig-object="rect"] rect, [data-savig-object="rect"] path').first()).toHaveAttribute('fill', '#0000ff');
  await panel.getByRole('button', { name: 'Close find' }).click();
  await expect(panel).toBeHidden();
});
