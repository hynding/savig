import { test, expect, type Page } from '@playwright/test';

/** Copy Motion, Paste Motion and Paste Properties (roadmap 19). */
async function drawRect(page: Page, x: number, y: number) {
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + 60, box.y + y + 40);
  await page.mouse.up();
}

async function runCommand(page: Page, search: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill(search);
  await palette.getByLabel('Command search').press('Enter');
  await expect(palette).toBeHidden();
}

test('copy one shape\'s motion and paste it, then paste chosen properties', async ({ page }) => {
  await page.goto('/');
  const ruler = page.getByTestId('timeline-ruler');
  const rot = page.getByLabel('rotation', { exact: true });
  await drawRect(page, 150, 60);
  // Key rotation 5 -> 50 over one second.
  await ruler.click({ position: { x: 0, y: 10 } });
  await rot.fill('5');
  await rot.press('Enter');
  await ruler.click({ position: { x: 100, y: 10 } });
  await rot.fill('50');
  await rot.press('Enter');
  await runCommand(page, 'copy motion');

  // A second shape at the playhead 0 takes the same 45 degree turn.
  await ruler.click({ position: { x: 0, y: 10 } });
  await drawRect(page, 300, 160);
  await runCommand(page, 'paste motion');
  await ruler.click({ position: { x: 100, y: 10 } });
  await expect.poll(async () => Number(await rot.inputValue())).toBeCloseTo(45, 0);

  // A third: Paste Properties lists what the clip carries; rotation is ticked, position is not.
  await ruler.click({ position: { x: 0, y: 10 } });
  await drawRect(page, 150, 220);
  await runCommand(page, 'paste properties');
  const dialog = page.getByRole('dialog', { name: 'Paste Properties' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Rotation')).toBeChecked();
  await expect(dialog.getByLabel('Position')).not.toBeChecked();
  await dialog.getByLabel('Rotation').uncheck();
  await expect(dialog.getByRole('button', { name: 'Paste selected properties' })).toBeDisabled();
  await dialog.getByLabel('Rotation').check();
  await dialog.getByRole('button', { name: 'Paste selected properties' }).click();
  await expect(dialog).toBeHidden();
  await ruler.click({ position: { x: 100, y: 10 } });
  await expect.poll(async () => Number(await rot.inputValue())).toBeCloseTo(45, 0);
});
