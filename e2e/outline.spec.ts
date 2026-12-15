import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// Outline panel (roadmap 17 slice 6, spec 2026-12-15-outline-design): the whole document as a
// tree; clicking a row inside a symbol enters it and selects the object; double-click renames.

function savig(): number[] {
  const base = { x: 40, y: 40, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };
  const project = {
    meta: { name: 'Outline', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.3.0' },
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

test('the Outline lists symbol contents, goes to them and renames them', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Outline.savig', savig());
  await expect(page).toHaveTitle('Outline — Savig');
  await page.getByTestId('outline-toggle').click();
  const tree = page.getByRole('tree', { name: 'Document outline' });
  await expect(tree.getByRole('treeitem')).toHaveCount(5);
  await expect(tree.getByRole('treeitem').nth(2)).toContainText('Inner');

  await page.getByLabel('Filter outline').fill('inside');
  await expect(tree.getByRole('treeitem')).toHaveCount(3);
  await tree.getByRole('treeitem').nth(2).getByRole('button', { name: /Inner/ }).click();
  await expect(tree.getByRole('treeitem').nth(2)).toHaveAttribute('aria-selected', 'true');
  // The editor is inside the Card symbol now: its breadcrumb shows.
  await expect(page.locator('[data-savig-object="inner"]')).toBeVisible();

  await page.getByLabel('Filter outline').fill('');
  await tree.getByRole('treeitem').filter({ hasText: 'Box' }).hover();
  await page.getByRole('button', { name: 'Rename Box in outline' }).click();
  const rename = page.getByLabel('New name for Box');
  await rename.fill('Red box');
  await rename.press('Enter');
  await expect(tree.getByRole('treeitem').filter({ hasText: 'Red box' })).toHaveCount(1);

  await page.getByRole('button', { name: 'Shapes', exact: true }).click();
  await expect(tree.getByRole('treeitem').filter({ hasText: 'Red box' })).toHaveCount(0);
});
