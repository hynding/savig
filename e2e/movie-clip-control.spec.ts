import { test, expect, type Page } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';

// Movie-clip control (roadmap 20 slice 1): buttons stop, jump and play a symbol instance's own
// timeline in the editor's preview, and a playing clip runs while the main timeline is stopped.

const rect = { id: 'rect', kind: 'vector', name: 'Rectangle', shapeType: 'rect', style: { fill: '#3366ff', stroke: 'none', strokeWidth: 0 } };
const obj = (id: string, assetId: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, assetId, zOrder: 0, anchorX: 0, anchorY: 0,
  base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, shapeBase: { width: 40, height: 40 }, tracks: {}, ...extra,
});
const click = (actions: unknown[]) => [{ id: 'b', event: 'click', actions }];

function clipFile(): number[] {
  const mover = obj('mover', 'rect', { tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 200, easing: 'linear' }] } });
  const layer = { ...obj('layer', '', { isGroup: true }), frames: { keys: [{ id: 'k1', time: 0 }, { id: 'k2', time: 1, label: 'half' }], end: 2 } };
  const sym = { id: 'sym', kind: 'symbol', name: 'Slider', objects: [mover, layer], width: 240, height: 40, duration: 2 };
  const project = {
    meta: { name: 'Clips', width: 640, height: 360, fps: 30, duration: 2, durationMode: 'manual', loop: false, version: 13, format: '13.18.0' },
    assets: [rect, sym],
    objects: [
      obj('inst', 'sym', { base: { x: 40, y: 40, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 } }),
      obj('toHalf', 'rect', { zOrder: 1, base: { x: 40, y: 200, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, behaviors: click([{ kind: 'clipGoto', args: { targetId: 'inst', label: 'half' } }]) }),
      obj('play', 'rect', { zOrder: 2, base: { x: 140, y: 200, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, behaviors: click([{ kind: 'clipPlay', args: { targetId: 'inst' } }]) }),
      obj('stop', 'rect', { zOrder: 3, base: { x: 240, y: 200, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, behaviors: click([{ kind: 'clipStop', args: { targetId: 'inst' } }]) }),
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

test('buttons jump, play and stop a movie clip while the main timeline stays put', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Clips.savig', clipFile());
  const stage = page.locator('section[aria-label="Stage"]');
  const leaf = stage.locator('[data-savig-object="inst/mover"]');
  await expect(leaf).toHaveCount(1);
  const shift = async () => {
    const t = (await leaf.getAttribute('transform')) ?? '';
    // The instance sits at x 40; the inner rect's own move adds to it.
    return [...t.matchAll(/translate\(([-\d.]+)/g)].reduce((sum, m) => sum + Number(m[1]), 0) - 40;
  };
  expect(await shift()).toBeCloseTo(0, 0);

  await page.getByTestId('preview-toggle').click();
  await expect(page.getByTestId('preview-toggle')).toHaveAttribute('aria-pressed', 'true');

  // Jump to the "half" label: the inner rect sits halfway and stays there.
  await stage.locator('[data-savig-object="toHalf"]').click();
  await expect.poll(shift).toBeCloseTo(100, 0);
  await page.waitForTimeout(300);
  expect(await shift()).toBeCloseTo(100, 0);

  // Play: the clip moves on its own clock while the main playhead stays at 0.
  await stage.locator('[data-savig-object="play"]').click();
  await expect.poll(shift, { timeout: 5000 }).not.toBeCloseTo(100, 0);

  // Stop: it holds wherever it was.
  await stage.locator('[data-savig-object="stop"]').click();
  const held = await shift();
  await page.waitForTimeout(300);
  expect(await shift()).toBeCloseTo(held, 1);

  // Leaving preview hands the clip back to its authored timing.
  await page.getByTestId('preview-toggle').click();
  await expect.poll(shift).toBeCloseTo(0, 0);
});

test('the published page plays a clip after its main timeline has ended', async ({ page }) => {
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
  await drop(page, 'Clips.savig', clipFile());
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object="inst/mover"]')).toHaveCount(1);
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
  const leaf = visitor.locator('[data-savig-object="inst/mover"]');
  const shift = async () => {
    const t = (await leaf.getAttribute('transform')) ?? '';
    return [...t.matchAll(/translate\(([-\d.]+)/g)].reduce((sum, m) => sum + Number(m[1]), 0) - 40;
  };
  // The 2 s main timeline plays once and stops on its last frame.
  await expect.poll(shift, { timeout: 6000 }).toBeCloseTo(200, 0);
  await visitor.locator('[data-savig-object="toHalf"]').click();
  await expect.poll(shift).toBeCloseTo(100, 0);
  await visitor.locator('[data-savig-object="play"]').click();
  await expect.poll(shift, { timeout: 5000 }).not.toBeCloseTo(100, 0);
  await visitor.locator('[data-savig-object="stop"]').click();
  const held = await shift();
  await visitor.waitForTimeout(300);
  expect(await shift()).toBeCloseTo(held, 1);
  await visitor.close();
});
