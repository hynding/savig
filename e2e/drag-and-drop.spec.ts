import { test, expect, type Page } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';

// Drag and drop (roadmap 20 slice 2): a piece follows the pointer while pressed, and its drop
// handler uses hitTest to tell whether it landed on the slot — in the editor preview and on the
// published page.

const rect = { id: 'rect', kind: 'vector', name: 'Rectangle', shapeType: 'rect', style: { fill: '#3366ff', stroke: 'none', strokeWidth: 0 } };
const obj = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, assetId: 'rect', zOrder: 0, anchorX: 0, anchorY: 0,
  base: { x, y, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, shapeBase: { width: 60, height: 60 }, tracks: {}, ...extra,
});

function dragFile(): number[] {
  const project = {
    meta: { name: 'Drag', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.18.0' },
    assets: [rect],
    objects: [
      obj('slot', 400, 150, { zOrder: 0 }),
      obj('piece', 60, 150, {
        zOrder: 1,
        behaviors: [
          { id: 'd', event: 'pointerdown', actions: [{ kind: 'startDrag' }] },
          { id: 'p', event: 'drop', actions: [{ kind: 'hide', args: { targetId: 'slot' }, if: "hitTest('piece', 'slot')" }] },
        ],
      }),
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

/** Press on the piece's centre, move to `to`'s centre in steps, release. */
async function dragOnto(page: Page, from: import('@playwright/test').Locator, to: { x: number; y: number }) {
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

const centre = async (l: import('@playwright/test').Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('in preview, dropping the piece on the slot hides the slot; elsewhere it stays', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Drag.savig', dragFile());
  const stage = page.locator('section[aria-label="Stage"]');
  const piece = stage.locator('[data-savig-object="piece"]');
  const slot = stage.locator('[data-savig-object="slot"]');
  await expect(piece).toHaveCount(1);
  await page.getByTestId('preview-toggle').click();
  await expect(page.getByTestId('preview-toggle')).toHaveAttribute('aria-pressed', 'true');

  // A drop short of the slot moves the piece but leaves the slot.
  const before = await centre(piece);
  await dragOnto(page, piece, { x: before.x + 80, y: before.y });
  await expect.poll(async () => (await centre(piece)).x).toBeGreaterThan(before.x + 60);
  await expect(slot).toBeVisible();

  // Onto the slot: hidden.
  await dragOnto(page, piece, await centre(slot));
  await expect(slot).toBeHidden();
});

test('the published page drags and drops too', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __saved?: { chunks: Uint8Array[] }[]; showSaveFilePicker?: unknown };
    w.__saved = [];
    w.showSaveFilePicker = async () => {
      const entry = { chunks: [] as Uint8Array[] };
      w.__saved!.push(entry);
      return { createWritable: async () => ({ write: async (c: Uint8Array | Blob) => void entry.chunks.push(c instanceof Blob ? new Uint8Array(await c.arrayBuffer()) : c), close: async () => {} }) };
    };
  });
  await page.goto('/');
  await drop(page, 'Drag.savig', dragFile());
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object="piece"]')).toHaveCount(1);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('Export HTML (Publish Settings)');
  await palette.getByLabel('Command search').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Export video' });
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __saved: { chunks: unknown[] }[] }).__saved[0]?.chunks.length ?? 0), { timeout: 30_000 }).toBeGreaterThan(0);
  const bytes = await page.evaluate(() => (window as unknown as { __saved: { chunks: Uint8Array[] }[] }).__saved[0].chunks.flatMap((c) => Array.from(c)));
  const files = unzipSync(new Uint8Array(bytes));
  const html = new TextDecoder().decode(files['index.html']);
  const runtime = new TextDecoder().decode(files['savig-runtime.js']);

  const visitor = await page.context().newPage();
  await visitor.setContent(html.replace('<script src="savig-runtime.js"></script>', () => `<script>${runtime}</script>`));
  const piece = visitor.locator('[data-savig-object="piece"]');
  const slot = visitor.locator('[data-savig-object="slot"]');
  await expect(piece).toBeVisible();
  await dragOnto(visitor, piece, await centre(slot));
  await expect(slot).toBeHidden();
  await visitor.close();
});
