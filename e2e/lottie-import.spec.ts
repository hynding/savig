import { test, expect } from '@playwright/test';

// Lottie import (roadmap 16, spec 2026-12-14-lottie-import): the Library's Import Lottie adds the
// animation as one symbol placed on the Stage (one undo step); File › Open opens a Lottie as a new
// document. Stage queries stay scoped to the Stage section (the library draws objects too).
const LOTTIE = {
  v: '5.7.0', fr: 30, ip: 0, op: 45, w: 200, h: 100, nm: 'Box anim', ddd: 0, assets: [],
  layers: [{
    ddd: 0, ind: 1, ty: 4, nm: 'Box', sr: 1, ip: 0, op: 45, st: 0, bm: 0, ao: 0,
    ks: { a: { a: 0, k: [0, 0] }, p: { a: 1, k: [{ t: 0, s: [20, 50], o: { x: [0.4], y: [0] }, i: { x: [0.6], y: [1] } }, { t: 45, s: [180, 50] }] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
    shapes: [
      { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [40, 40] }, r: { a: 0, k: 0 } },
      { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
    ],
  }],
};

test('Import Lottie adds the animation as a symbol on the Stage, undone in one step', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import Lottie').setInputFiles({ name: 'box.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(LOTTIE)) });
  await expect(page.getByText('Imported the Lottie animation "box" as a symbol.')).toBeVisible();
  const stage = page.locator('section[aria-label="Stage"]');
  const leaves = stage.locator('[data-savig-object*="/"]');
  await expect(leaves).toHaveCount(1);
  // The box moves across the symbol's timeline.
  const left = () => leaves.first().evaluate((el) => el.getBoundingClientRect().left);
  const start = await left();
  for (let i = 0; i < 20; i++) await page.keyboard.press('.');
  await expect.poll(left).toBeGreaterThan(start + 20);

  await page.keyboard.press('Control+z');
  await expect(leaves).toHaveCount(0);
});

test('File › Open opens a Lottie as a new document', async ({ page }) => {
  await page.addInitScript((json) => {
    const w = window as unknown as { showOpenFilePicker?: unknown };
    w.showOpenFilePicker = async () => [{ getFile: async () => new File([json], 'box.json', { type: 'application/json' }) }];
    window.confirm = () => true;
  }, JSON.stringify(LOTTIE));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('Imported the Lottie animation "Box anim".')).toBeVisible();
  const stage = page.locator('section[aria-label="Stage"]');
  await expect(stage.locator('[data-savig-object]')).toHaveCount(1);
});
