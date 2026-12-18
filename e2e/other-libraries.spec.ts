import { test, expect } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

/** Other libraries (roadmap 17, spec 2026-12-15-library-management): open another .savig's library
 *  and import a symbol with what it needs; My Library keeps items across documents and reloads. */
function librarySavig(): Buffer {
  const project = {
    meta: { name: 'Kit', width: 200, height: 200, fps: 24, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.19.0' },
    libraryFolders: [{ id: 'fold', name: 'Nature' }],
    assets: [
      { id: 'leafShape', kind: 'vector', name: 'Leaf', shapeType: 'ellipse', style: { fill: '#2a2', stroke: 'none', strokeWidth: 0 } },
      { id: 'Tree', kind: 'symbol', name: 'Tree', folderId: 'fold', width: 40, height: 40, duration: 0, objects: [{ id: 'leaf', name: 'Leaf', assetId: 'leafShape', zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, anchorX: 0, anchorY: 0, tracks: {}, geometry: { width: 40, height: 40 } }] },
      { id: 'logo', kind: 'svg', name: 'Logo', normalizedContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#00c"/></svg>', viewBox: '0 0 10 10', width: 10, height: 10 },
    ],
    objects: [],
    audioClips: [],
  };
  return Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(project)) }));
}

/** Bytes of My Library as saved in IndexedDB (0 when none): saves are async, so wait for them
 *  before a reload. */
async function storedSize(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open('savig-my-library', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('state');
        req.onsuccess = () => {
          const get = req.result.transaction('state').objectStore('state').get('current');
          get.onsuccess = () => {
            req.result.close();
            resolve((get.result as Uint8Array | undefined)?.length ?? 0);
          };
          get.onerror = () => resolve(0);
        };
        req.onerror = () => resolve(0);
      }),
  );
}

test('Open Library imports a symbol and what it needs; My Library carries items across documents', async ({ page }) => {
  await page.goto('/');
  const assets = page.locator('section[aria-label="Assets"]');
  await assets.getByLabel('Choose a library file').setInputFiles({ name: 'Kit.savig', mimeType: 'application/octet-stream', buffer: librarySavig() });
  const external = assets.getByTestId('external-library');
  await expect(external).toContainText('Kit');
  await expect(external.getByText('Tree')).toBeVisible();
  await expect(external.getByText('Logo')).toBeVisible();

  await external.getByRole('button', { name: 'Import Tree' }).click();
  const symbols = page.getByTestId('symbols-section');
  await expect(symbols.getByText(/^Tree \(0\)$/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Imported 1 item.' })).toBeVisible();
  // Placing it draws its leaf: the shape came along.
  await symbols.getByText(/^Tree \(0\)$/).click();
  await expect(page.locator('section[aria-label="Stage"] [data-savig-object*="/"]')).toHaveCount(1);

  // Add everything in Kit to My Library, close Kit, and start a new document.
  await external.getByRole('button', { name: '+ My Library' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added 2 items to My Library.' })).toBeVisible();
  await expect.poll(() => storedSize(page)).toBeGreaterThan(0);
  await external.getByRole('button', { name: 'Close Kit' }).click();
  await expect(external).toHaveCount(0);

  await page.reload();
  await assets.getByRole('button', { name: 'My Library', exact: true }).click();
  const mine = assets.getByTestId('my-library');
  await expect(mine.getByText('Logo')).toBeVisible();
  await mine.getByRole('button', { name: 'Import Logo' }).click();
  await expect(assets.getByRole('button', { name: 'Logo', exact: true })).toBeVisible();

  // Remove refuses nothing here (Tree's leaf isn't a library item) and saves at once.
  const before = await storedSize(page);
  await mine.getByRole('button', { name: 'Remove Tree from My Library' }).click();
  await expect(mine.getByText('Tree')).toHaveCount(0);
  await expect.poll(() => storedSize(page)).not.toBe(before);
  await page.reload();
  await assets.getByRole('button', { name: 'My Library', exact: true }).click();
  await expect(assets.getByTestId('my-library').getByText('Logo')).toBeVisible();
  await expect(assets.getByTestId('my-library').getByText('Tree')).toHaveCount(0);
});

test('Add to My Library from the preview pane', async ({ page }) => {
  await page.goto('/');
  const assets = page.locator('section[aria-label="Assets"]');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#c0c"/></svg>';
  await assets.getByLabel('Import SVG').setInputFiles({ name: 'dot.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await assets.getByRole('button', { name: 'dot.svg', exact: true }).hover();
  await assets.getByTestId('library-preview').getByRole('button', { name: 'Add to My Library' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added "dot.svg" to My Library.' })).toBeVisible();
  await assets.getByRole('button', { name: 'My Library', exact: true }).click();
  await expect(assets.getByTestId('my-library').getByText('dot.svg')).toBeVisible();
});
