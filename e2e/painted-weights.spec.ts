import { expect, test, type Page } from '@playwright/test';

// Roadmap 18: painted weights — bind a bar to two bones, then brush the first bone's weight up
// over the bar's right end; those nodes now follow bone 1.
async function stagePoint(page: Page) {
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  return (x: number, y: number) => ({ x: box.x + x, y: box.y + y });
}

test('paint a bone weight onto a skinned bar', async ({ page }) => {
  await page.goto('/');
  const at = await stagePoint(page);
  const tools = page.getByRole('group', { name: 'Tools' });
  const drag = async (a: { x: number; y: number }, b: { x: number; y: number }) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
    await page.mouse.move(b.x, b.y);
    await page.mouse.up();
  };
  await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await drag(at(150, 140), at(330, 160));
  await tools.getByRole('button', { name: 'Bone', exact: true }).click();
  await drag(at(150, 150), at(240, 150));
  await drag(at(241, 151), at(330, 150));
  await tools.getByRole('button', { name: 'Select', exact: true }).click();
  const layers = page.locator('[aria-label="Layers"]');
  await layers.getByText('Rectangle', { exact: false }).first().click();
  await layers.getByText('Bone 1', { exact: true }).click({ modifiers: ['Shift'] });
  await page.getByTestId('inspector-bind-skin').click();
  await expect(page.getByTestId('inspector-skin')).toContainText('2 bones');

  // Select just the bar, open the weight brush on Bone 1.
  await layers.getByText('Rectangle', { exact: false }).first().click();
  await page.getByRole('button', { name: 'Paint weights' }).click();
  await expect(page.getByTestId('weight-brush')).toBeVisible();
  await page.getByLabel('Weight bone').selectOption({ label: 'Bone 1' });
  const dots = page.locator('[data-testid="weight-paint"] [data-testid="weight-dot"]');
  expect(await dots.count()).toBeGreaterThan(8);
  const rightEnd = async () => {
    const vals: number[] = [];
    for (const d of await dots.all()) {
      const b = (await d.boundingBox())!;
      if (b.x - at(0, 0).x > 315) vals.push(Number(await d.getAttribute('data-weight')));
    }
    return Math.max(...vals);
  };
  const before = await rightEnd();
  expect(before).toBeLessThan(0.5);

  const size = page.getByLabel('Weight brush size');
  await size.fill('25');
  await size.press('Enter');
  await page.getByLabel('Weight brush strength').fill('1');
  await page.getByLabel('Weight brush strength').press('Enter');
  await drag(at(325, 150), at(330, 150));
  await expect.poll(rightEnd).toBeGreaterThan(0.9);

  // One undo step for the stroke.
  await page.keyboard.press('Control+z');
  await expect.poll(rightEnd).toBeLessThan(0.5);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('weight-paint')).toHaveCount(0);
});
