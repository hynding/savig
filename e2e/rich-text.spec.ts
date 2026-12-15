import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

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
