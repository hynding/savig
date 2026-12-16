import { test, expect, type Page } from '@playwright/test';

// Document tabs (roadmap 18): several documents open at once. The tab strip shows once a second
// document is open; each tab keeps its own objects and undo history.
async function command(page: Page, name: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill(name);
  await palette.getByLabel('Command search').press('Enter');
}

test('open a second document in a tab, switch between them and close it', async ({ page }) => {
  await page.goto('/');
  const stage = page.locator('section[aria-label="Stage"]');
  const objects = stage.locator('[data-savig-object]');
  const tabs = page.getByRole('tablist', { name: 'Open documents' });
  await expect(tabs).toHaveCount(0); // one document: no strip

  await page.getByLabel('Import SVG').setInputFiles('e2e/fixtures/box.svg');
  await page.getByTestId(/^asset-/).first().click();
  await expect(objects).toHaveCount(1);

  await command(page, 'New tab');
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  await expect(objects).toHaveCount(0);
  await expect(tabs.getByRole('tab', { selected: true })).toHaveText('Untitled');

  // The first tab has unsaved changes and keeps its drawing.
  const first = tabs.getByRole('tab').first();
  await expect(first).toContainText('•');
  await first.click();
  await expect(objects).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(objects).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(objects).toHaveCount(1);

  await command(page, 'Next tab');
  await expect(objects).toHaveCount(0);
  await tabs.getByRole('button', { name: 'New document tab' }).click();
  await expect(tabs.getByRole('tab')).toHaveCount(3);

  // Closing the untouched tab doesn't ask; closing the edited one asks first.
  await tabs.getByRole('button', { name: /^Close tab/ }).last().click();
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); void d.dismiss(); });
  await tabs.getByRole('button', { name: /^Close tab/ }).first().click();
  await expect.poll(() => asked).toContain('without saving');
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  page.once('dialog', (d) => void d.accept());
  await tabs.getByRole('button', { name: /^Close tab/ }).first().click();
  await expect(tabs).toHaveCount(0);
  await expect(objects).toHaveCount(0);
});

test('New opens a new tab when the document has work in it, and Open opens beside it', async ({ page }) => {
  await page.goto('/');
  const objects = page.locator('section[aria-label="Stage"] [data-savig-object]');
  const tabs = page.getByRole('tablist', { name: 'Open documents' }).getByRole('tab');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(tabs).toHaveCount(0); // an untouched Untitled is just reset
  await page.getByLabel('Import SVG').setInputFiles('e2e/fixtures/box.svg');
  await page.getByTestId(/^asset-/).first().click();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(tabs).toHaveCount(2);
  await expect(objects).toHaveCount(0);
  await tabs.first().click();
  await expect(objects).toHaveCount(1);
});
