/**
 * Button sounds and script sounds (roadmap 19): a button symbol's Over sound plays as the pointer
 * enters it, in the editor preview and in the exported page. Web Audio is stubbed so the test
 * can count the sounds started.
 */
import { test, expect, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeWav } from './util/wav';

/** Replaces AudioContext with a stub that records each started buffer source. */
const stubAudio = () => {
  const w = window as unknown as { __started: number; AudioContext: unknown };
  w.__started = 0;
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} });
  const node = () => ({ connect() {}, disconnect() {} });
  class Ctx {
    currentTime = 0;
    destination = {};
    resume() { return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({ duration: 0.1 }); }
    createGain() { return { ...node(), gain: param() }; }
    createStereoPanner() { return { ...node(), pan: param() }; }
    createBiquadFilter() { return { ...node(), type: 'lowpass', frequency: param() }; }
    createBufferSource() {
      return { ...node(), buffer: null, onended: null, start() { w.__started++; }, stop() {} };
    }
  }
  w.AudioContext = Ctx;
};

async function authorSoundButton(page: Page) {
  await page.addInitScript(stubAudio);
  await page.addInitScript(() => {
    delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto('/');
  await page.getByLabel('Import Audio').setInputFiles({ name: 'hover.wav', mimeType: 'audio/wav', buffer: makeWav() });
  const stage = page.locator('section[aria-label="Stage"]');
  const box = (await stage.locator('svg').first().boundingBox())!;
  const tools = page.getByRole('group', { name: 'Tools' });
  await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 120, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 180);
  await page.mouse.up();
  await tools.getByRole('button', { name: 'Select' }).click();
  await stage.locator('[data-savig-object]').first().click();
  await page.getByRole('button', { name: 'Create Symbol', exact: true }).click();
  const leaf = stage.locator('[data-savig-object*="/"]').first();
  await leaf.click();
  await page.getByTestId('symbol-button').check();
  await page.getByLabel('Over sound').selectOption({ label: 'hover.wav' });
  return { stage, box, leaf };
}

const started = (page: Page) => page.evaluate(() => (window as unknown as { __started: number }).__started);

test('the Over sound plays as the pointer enters the button in the preview', async ({ page }) => {
  const { box, leaf } = await authorSoundButton(page);
  await page.getByTestId('preview-toggle').click();
  await leaf.hover({ force: true });
  await expect.poll(() => started(page)).toBe(1);
  await page.mouse.move(box.x + 400, box.y + 350);
  await leaf.hover({ force: true });
  await expect.poll(() => started(page)).toBe(2);
});

test('the exported page plays the Over sound too', async ({ page }) => {
  const { leaf } = await authorSoundButton(page);
  const id = (await leaf.getAttribute('data-savig-object'))!;
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const download = await downloadPromise;
  const chunks: Buffer[] = [];
  for await (const c of (await download.createReadStream()) as NodeJS.ReadableStream) chunks.push(c as Buffer);
  const dir = mkdtempSync(join(tmpdir(), 'savig-button-sound-'));
  for (const [p, data] of Object.entries(unzipSync(new Uint8Array(Buffer.concat(chunks))))) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), data);
  }
  const exported = await page.context().newPage();
  await exported.addInitScript(stubAudio);
  await exported.goto(pathToFileURL(join(dir, 'index.html')).href);
  await exported.locator(`[data-savig-object$="${id}"]`).hover({ force: true });
  await expect.poll(() => started(exported)).toBe(1);
});
