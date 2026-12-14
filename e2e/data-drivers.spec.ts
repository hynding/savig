import { test, expect } from '@playwright/test';

// Data drivers (roadmap 16, spec 2026-12-14-data-drivers): import a CSV into the Library, view it,
// drive a rectangle's y from a column (baked to keys), re-import the file and watch it follow,
// then unbind.
test('a data table column drives a property, and a re-import updates it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 280, box.y + 160);
  await page.mouse.up();

  await page.getByLabel('Import Data', { exact: true }).setInputFiles({ name: 'chart.csv', mimeType: 'text/csv', buffer: Buffer.from('t,h\n0,10\n1,50\n2,100\n') });
  await expect(page.getByText('Imported "chart": 3 rows, 2 columns.')).toBeVisible();

  // The Library row opens the table.
  await page.getByRole('button', { name: '▦ chart', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Data table chart' });
  await expect(dialog.getByTestId('data-table-summary')).toContainText('3 rows, 2 columns');
  await expect(dialog.locator('tbody tr')).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Select the rectangle again (the dialog took focus) and drive its y from column h.
  await page.mouse.click(box.x + 240, box.y + 130);
  await page.getByTestId('driver-property').selectOption('y');
  await page.getByTestId('driver-source').selectOption({ label: 'chart: h' });
  await page.getByTestId('driver-every').fill('1');
  await page.getByTestId('driver-bind').click();
  await expect(page.getByTestId('driver-card-y')).toContainText('Y ← chart: h');
  const y = page.getByLabel('y', { exact: true });
  await expect(y).toHaveValue('10');

  // Re-import from the table viewer: the driven keys follow.
  await page.getByRole('button', { name: '▦ chart', exact: true }).click();
  await page.getByLabel('Re-import data').setInputFiles({ name: 'chart.csv', mimeType: 'text/csv', buffer: Buffer.from('t,h\n0,30\n1,60\n') });
  await expect(page.getByTestId('data-table-summary')).toContainText('2 rows, 2 columns, drives 1 property');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(y).toHaveValue('30');

  // Unbind keeps the baked keys.
  await page.getByTestId('driver-card-y').getByRole('button', { name: 'Unbind' }).click();
  await expect(page.getByTestId('driver-card-y')).toHaveCount(0);
  await expect(y).toHaveValue('30');
});
