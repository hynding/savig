import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// Art / pattern brushes (roadmap 20): pick a library symbol as the stroke's brush in the
// Inspector; Art stretches one copy along the line, Pattern repeats copies; one undo step each.

const bar = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 40, y: 0 } }, { anchor: { x: 40, y: 12 } }, { anchor: { x: 0, y: 12 } }] };
const line = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 300, y: 0 } }] };

function file(): number[] {
  const project = {
    meta: { name: 'Brush', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.19.0' },
    assets: [
      { id: 'bar', kind: 'vector', name: 'Bar', shapeType: 'path', path: bar, style: { fill: '#22aa22', stroke: 'none', strokeWidth: 0 } },
      { id: 'leaf', kind: 'symbol', name: 'Leaf', objects: [{ id: 'b', name: 'b', assetId: 'bar', zOrder: 0, anchorX: 0, anchorY: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {} }], width: 40, height: 12, duration: 0 },
      { id: 'va', kind: 'vector', name: 'Line', shapeType: 'path', path: line, style: { fill: 'none', stroke: '#000000', strokeWidth: 16 } },
    ],
    objects: [{ id: 'o', name: 'Vine', assetId: 'va', zOrder: 0, anchorX: 0, anchorY: 0, base: { x: 100, y: 150, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {} }],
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

test('art and pattern brushes bend a symbol along the stroke', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Brush.savig', file());
  const stage = page.locator('section[aria-label="Stage"]');
  const vine = stage.locator('[data-savig-object="o"]');
  await expect(vine).toHaveCount(1);
  await vine.locator('path').first().click({ force: true });

  await page.getByLabel('stroke brush').selectOption({ label: 'Leaf' });
  const pieces = vine.locator('[data-savig-brush] path');
  await expect(pieces).toHaveCount(1);
  await expect(pieces).toHaveAttribute('fill', '#22aa22');
  const art = (await pieces.getAttribute('d'))!;
  expect(art.match(/Z/g)).toHaveLength(1);

  await page.getByLabel('brush mode').selectOption('pattern');
  await expect.poll(async () => ((await pieces.getAttribute('d')) ?? '').match(/Z/g)?.length ?? 0).toBeGreaterThan(5);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => ((await pieces.getAttribute('d')) ?? '').match(/Z/g)?.length ?? 0).toBe(1);
  await page.keyboard.press('Control+z');
  await expect(vine.locator('[data-savig-brush]')).toHaveCount(0);
});
