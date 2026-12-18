import { test, expect, type Locator, type Page } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';

// Layer parenting (roadmap 20 slice 7): pick a parent in the Inspector and the object follows it
// without being grouped — linking keeps it in place, dragging the parent carries it along, and
// the published page plays the follow.

const rect = { id: 'rect', kind: 'vector', name: 'Rectangle', shapeType: 'rect', style: { fill: '#3366ff', stroke: 'none', strokeWidth: 0 } };
const obj = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, assetId: 'rect', zOrder: 0, anchorX: 0, anchorY: 0,
  base: { x, y, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, shapeBase: { width: 60, height: 60 }, tracks: {}, ...extra,
});

function file(objects: unknown[]): number[] {
  const project = {
    meta: { name: 'Parent', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.19.0' },
    assets: [rect],
    objects,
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

const box = async (l: Locator) => (await l.boundingBox())!;

test('linking keeps the object in place, then it follows its parent', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Parent.savig', file([obj('arm', 100, 150, { name: 'Arm' }), obj('hand', 300, 150, { name: 'Hand', zOrder: 1 })]));
  const stage = page.locator('section[aria-label="Stage"]');
  const arm = stage.locator('[data-savig-object="arm"]');
  const hand = stage.locator('[data-savig-object="hand"]');
  await expect(hand).toHaveCount(1);

  await hand.click();
  const before = await box(hand);
  const picker = page.getByLabel('Parent layer');
  await picker.selectOption({ label: 'Arm' });
  await expect(picker).toHaveValue('arm');
  await expect(page.getByTestId('follows-badge-hand')).toContainText('Arm');
  const linked = await box(hand);
  expect(Math.abs(linked.x - before.x)).toBeLessThan(1);
  expect(Math.abs(linked.y - before.y)).toBeLessThan(1);

  // Drag the arm: the hand comes along by the same amount.
  const a = await box(arm);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 60, a.y + a.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  const armMoved = (await box(arm)).x - a.x;
  expect(armMoved).toBeGreaterThan(20);
  await expect.poll(async () => Math.round((await box(hand)).x - linked.x)).toBe(Math.round(armMoved));

  // Unlinking leaves it where it is.
  await hand.click();
  const placed = await box(hand);
  await page.getByLabel('Parent layer').selectOption({ label: 'None' });
  await expect(page.getByTestId('follows-badge-hand')).toHaveCount(0);
  const after = await box(hand);
  expect(Math.abs(after.x - placed.x)).toBeLessThan(1);
  expect(Math.abs(after.y - placed.y)).toBeLessThan(1);
});

test('dragging a follower of a turned parent tracks the pointer', async ({ page }) => {
  await page.goto('/');
  const turned = obj('arm', 100, 150, { name: 'Arm', base: { x: 100, y: 150, scaleX: 1, scaleY: 1, rotation: 90, opacity: 1 } });
  await drop(page, 'Parent.savig', file([turned, obj('hand', 60, 0, { name: 'Hand', zOrder: 1, followId: 'arm' })]));
  const hand = page.locator('section[aria-label="Stage"] [data-savig-object="hand"]');
  await expect(hand).toHaveCount(1);
  const h = await box(hand);
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + 50, h.y + h.height / 2, { steps: 6 });
  await page.mouse.up();
  const moved = await box(hand);
  expect(moved.x - h.x).toBeGreaterThan(25);
  expect(Math.abs(moved.y - h.y)).toBeLessThan(3);
});

test('the published page plays a follow', async ({ page }) => {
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
  const moving = obj('arm', 0, 150, { name: 'Arm', tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 300, easing: 'linear' }] } });
  await drop(page, 'Parent.savig', file([moving, obj('hand', 100, 0, { name: 'Hand', zOrder: 1, followId: 'arm' })]));
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object="hand"]')).toHaveCount(1);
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
  const arm = visitor.locator('[data-savig-object="arm"]');
  const hand = visitor.locator('[data-savig-object="hand"]');
  await expect(hand).toBeVisible();
  // Once the arm has slid right, the hand sits the same distance to its right as at the start.
  await expect.poll(async () => (await box(arm)).x, { timeout: 5000 }).toBeGreaterThan(200);
  await expect.poll(async () => {
    const gap = (await box(hand)).x - (await box(arm)).x;
    return Math.abs(gap - 100 * ((await box(arm)).width / 60)) < 3;
  }).toBe(true);
  await visitor.close();
});
