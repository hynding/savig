import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEMO = fileURLToPath(new URL('../apps/react/public/stick.savig', import.meta.url));

test('dropping a .savig on the Stage opens it as the document', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"] svg').first();
  await stage.waitFor();
  const bytes = [...readFileSync(DEMO)];
  await stage.evaluate((el, data) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], 'Dropped.savig', { type: 'application/zip' }));
    const r = el.getBoundingClientRect();
    for (const type of ['dragover', 'drop']) {
      el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + 50, clientY: r.y + 50 }));
    }
  }, bytes);
  await expect(page).toHaveTitle('Dropped — Savig');
  await expect(page.locator('[data-savig-object]').first()).toBeVisible();
});
