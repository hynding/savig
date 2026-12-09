import { test, expect, type Page } from '@playwright/test';

async function drawTwoAndGroup(page: Page) {
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  const tools = page.getByRole('group', { name: 'Tools' });
  for (const [x0, y0] of [[120, 120], [300, 120]]) {
    await tools.getByRole('button', { name: 'Rectangle', exact: true }).click();
    await page.mouse.move(box.x + x0, box.y + y0);
    await page.mouse.down();
    await page.mouse.move(box.x + x0 + 60, box.y + y0 + 60);
    await page.mouse.up();
  }
  const objects = page.locator('[data-savig-object]');
  await objects.nth(0).click();
  await objects.nth(1).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Group', exact: true }).click();
}

test('Layers: a child row selects the child, and group names line up with siblings', async ({ page }) => {
  await page.goto('/');
  await drawTwoAndGroup(page);
  // A third, ungrouped object at depth 0 next to the group.
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(box.x + 200, box.y + 260);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 320);
  await page.mouse.up();

  const layers = page.locator('[aria-label="Layers"]');
  const top = layers.locator('[data-depth="0"]');
  await expect(top).toHaveCount(2);
  // The group's name starts where its depth-0 sibling's name starts.
  const nameX = async (i: number) => (await top.nth(i).locator('span').first().boundingBox())!.x;
  expect(Math.abs((await nameX(0)) - (await nameX(1)))).toBeLessThan(1);

  const child = layers.locator('[data-depth="1"]').first();
  await child.click();
  await expect(child).toHaveAttribute('data-selected', 'true');
  await expect(layers.locator('[data-selected="true"]')).toHaveCount(1);
});

test('dark mode: unstyled panel buttons and the Master toggle use the dark theme', async ({ page }) => {
  await page.goto('/');
  await drawTwoAndGroup(page);
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark') {
    await page.getByRole('button', { name: 'Toggle theme' }).click();
  }
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const luminance = (css: string) => {
    const [r, g, b] = css.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  };
  const ungroup = page.getByRole('button', { name: 'Ungroup', exact: true }); // the group is selected
  await expect(ungroup).toBeVisible();
  const colors = async (btn: typeof ungroup) =>
    btn.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, fg: cs.color };
    });
  const checks = [await colors(ungroup)];
  await page.getByRole('button', { name: 'Add scene' }).click(); // two scenes -> the Master toggle shows
  checks.push(await colors(page.getByTestId('master-toggle')));
  for (const { bg, fg } of checks) {
    expect(luminance(bg)).toBeLessThan(0.3); // dark surface...
    expect(luminance(fg)).toBeGreaterThan(0.7); // ...with light text
  }
});
