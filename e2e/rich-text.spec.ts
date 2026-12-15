import { test, expect, type Page } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Rich text (roadmap 17, spec 2026-12-15-rich-text-design): a wrapped, styled text draws as lines
// on the Stage, and editing it re-measures the line breaks with the browser's fonts.

const CONTENT = 'The quick brown fox jumps over the lazy dog.\nSecond paragraph';

function savig(): number[] {
  const project = {
    meta: { name: 'Rich', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.3.0' },
    assets: [
      { id: 'ta', kind: 'text', name: 'Para', content: CONTENT, fontSize: 24, fill: '#222222', width: 220, align: 'left', styles: [{ start: 4, end: 9, bold: true, fill: '#cc0000' }] },
    ],
    objects: [{ id: 'para', name: 'Para', assetId: 'ta', zOrder: 0, base: { x: 40, y: 40, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, anchorX: 0, anchorY: 0, tracks: {} }],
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

test('a wrapped, styled text draws as lines inside its box and re-wraps when edited', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Rich.savig', savig());
  await expect(page).toHaveTitle('Rich — Savig');
  const text = page.locator('[data-savig-object="para"] text');
  await expect(text).toHaveCount(1);
  const lines = text.locator(':scope > tspan');
  expect(await lines.count()).toBeGreaterThanOrEqual(3);
  await expect(text.locator('tspan[font-weight="bold"]')).toHaveText('quick');
  // Every line stays inside the 220 px wrap box (in the text's own units).
  const widest = await text.evaluate((el) => Math.max(...[...el.querySelectorAll(':scope > tspan')].map((t) => (t as SVGTextContentElement).getComputedTextLength())));
  expect(widest).toBeLessThanOrEqual(222);

  // Editing the content re-measures the breaks: a shorter text takes fewer lines.
  await text.locator('tspan[font-weight="bold"]').click();
  const field = page.getByLabel('text content', { exact: true });
  await expect(field).toBeVisible();
  await field.fill('Short');
  await field.blur();
  await expect(text.locator(':scope > tspan')).toHaveCount(1);
});

test('type on the Stage: double-click opens a field, Mod+B bolds the selection, Escape closes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.mouse.click(box.x + 150, box.y + 150);
  // Placing a text opens it for typing with everything selected.
  const field = page.getByLabel('Type text');
  await expect(field).toBeFocused();
  await page.keyboard.type('Hello world');
  // Select "world" and bold it.
  await page.keyboard.press('Shift+ArrowLeft');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByTestId('text-style-scope')).toHaveText('Style: selected characters');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  const text = page.locator('section[aria-label="Stage"] [data-savig-object] text');
  await expect(text.locator('tspan[font-weight="bold"]')).toHaveText('world');
  // A second paragraph: Enter in the Inspector's content field.
  await page.getByLabel('text content', { exact: true }).fill('Hello world\nSecond line');
  await page.getByLabel('text content', { exact: true }).blur();
  await expect(text.locator(':scope > tspan')).toHaveCount(2);
  // Double-click reopens it; the wrap handle shows when not typing.
  await expect(page.getByTestId('text-width-handle')).toBeVisible();
  await text.dblclick();
  await expect(page.getByLabel('Type text')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('dragging the wrap handle gives the text a wrap box', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Rich.savig', savig());
  await page.locator('[data-savig-object="para"] text tspan').first().click();
  const handle = page.getByTestId('text-width-handle');
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 200, hb.y + 5, { steps: 5 });
  await page.mouse.up();
  const width = await page.getByLabel('wrap width', { exact: true }).inputValue();
  expect(Number(width)).toBeGreaterThan(300);
});

function fieldsDoc(): number[] {
  const base = { kind: 'text', fontSize: 24, fill: '#222222' };
  const object = (id: string, assetId: string, y: number) => ({ id, name: id, assetId, zOrder: y, base: { x: 40, y, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, anchorX: 0, anchorY: 0, tracks: {} });
  const project = {
    meta: { name: 'Fields', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.3.0' },
    assets: [
      { ...base, id: 'ask', name: 'Name box', content: 'Ann', field: { kind: 'input', variable: 'who', maxChars: 8 } },
      { ...base, id: 'hello', name: 'Hello', content: 'Hello, {who}!', field: { kind: 'dynamic' } },
    ],
    objects: [object('ask', 'ask', 40), object('hello', 'hello', 120)],
    audioClips: [],
  };
  return [...zipSync({ 'project.json': strToU8(JSON.stringify(project)) })];
}

test('input and dynamic fields: typing in preview updates the dynamic text; leaving preview restores', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Fields.savig', fieldsDoc());
  await expect(page).toHaveTitle('Fields — Savig');
  const hello = page.locator('[data-savig-object="hello"] text');
  await expect(hello).toHaveText('Hello, {who}!'); // the Stage shows the template
  await page.getByTestId('preview-toggle').click();
  const box = page.getByRole('textbox', { name: 'Name box' });
  await expect(box).toHaveValue('Ann');
  await box.fill('Zoë the great');
  await expect(box).toHaveValue('Zoë the ');
  await expect(hello).toHaveText('Hello, Zoë the !');
  await page.getByTestId('preview-toggle').click();
  await expect(page.getByRole('textbox', { name: 'Name box' })).toHaveCount(0);
  await expect(hello).toHaveText('Hello, {who}!');
});

test('input and dynamic fields work in the exported HTML player', async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await page.goto('/');
  await drop(page, 'Fields.savig', fieldsDoc());
  await expect(page).toHaveTitle('Fields — Savig');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const download = await downloadPromise;
  const chunks: Buffer[] = [];
  for await (const c of (await download.createReadStream()) as NodeJS.ReadableStream) chunks.push(c as Buffer);
  const dir = mkdtempSync(join(tmpdir(), 'savig-fields-'));
  for (const [p, data] of Object.entries(unzipSync(new Uint8Array(Buffer.concat(chunks))))) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), data);
  }
  const player = await page.context().newPage();
  await player.goto(pathToFileURL(join(dir, 'index.html')).href);
  const hello = player.locator('[data-savig-object$="hello"] text');
  await expect(hello).toHaveText('Hello, Ann!');
  const box = player.getByRole('textbox', { name: 'Name box' });
  await box.fill('Max');
  await expect(hello).toHaveText('Hello, Max!');
});
