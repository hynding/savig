import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// Timers, looks and Code Snippets (roadmap 20 slice 3): a snippet added from the dialog makes an
// object grow on hover in preview; a repeating timer turns and repaints an object, and leaving
// preview puts its colour back.

const rect = { id: 'rect', kind: 'vector', name: 'Rectangle', shapeType: 'rect', style: { fill: '#3366ff', stroke: 'none', strokeWidth: 0 } };
const obj = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, assetId: 'rect', zOrder: 0, anchorX: 0, anchorY: 0,
  base: { x, y, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, shapeBase: { width: 80, height: 80 }, tracks: {}, ...extra,
});

function file(): number[] {
  const project = {
    meta: { name: 'Looks', width: 640, height: 360, fps: 30, duration: 1, durationMode: 'manual', loop: false, version: 13, format: '13.19.0' },
    assets: [rect],
    objects: [obj('box', 80, 120), obj('spinner', 360, 120, { zOrder: 1 })],
    interactions: {
      variables: [{ name: 'n', initial: 0 }],
      handlers: [
        { id: 's', event: 'sceneStart', actions: [{ kind: 'startTimer', args: { name: 'beat', seconds: '0.1', repeat: 'true' } }] },
        { id: 't', event: 'timer', key: 'beat', actions: [
          { kind: 'setVar', args: { name: 'n', value: 'n + 1' } },
          { kind: 'setRotation', args: { targetId: 'spinner', value: 'n * 10' } },
          { kind: 'setFill', args: { targetId: 'spinner', value: "'#e53935'" }, if: 'n >= 3' },
          { kind: 'stopTimer', args: { name: 'beat' }, if: 'n >= 5' },
        ] },
      ],
    },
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

test('a snippet from the dialog makes an object grow on hover; a timer turns and repaints another', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'Looks.savig', file());
  const stage = page.locator('section[aria-label="Stage"]');
  const box = stage.locator('[data-savig-object="box"]');
  const spinner = stage.locator('[data-savig-object="spinner"]');
  await expect(box).toHaveCount(1);

  // Select the box, open Code Snippets from the palette, add "Grow on hover".
  await box.click();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Command search').fill('Code Snippets');
  await palette.getByLabel('Command search').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Code Snippets' });
  await dialog.getByRole('option', { name: 'Grow on hover' }).click();
  await expect(dialog.getByLabel('Snippet behavior')).toContainText('setScale(x=1.1)');
  await dialog.getByRole('button', { name: 'Add snippet' }).click();
  await expect(dialog).not.toBeVisible();

  await page.getByTestId('preview-toggle').click();
  await expect(page.getByTestId('preview-toggle')).toHaveAttribute('aria-pressed', 'true');
  await box.hover();
  await expect(box).toHaveAttribute('transform', /scale\(1\.1 1\.1\)/);

  // The timer turns the spinner and paints it red after three beats, then stops at five.
  await expect(spinner).toHaveAttribute('transform', /rotate\(50\)/, { timeout: 5000 });
  await expect(spinner.locator('rect')).toHaveAttribute('fill', '#e53935');

  // Leaving preview restores the authored colour.
  await page.getByTestId('preview-toggle').click();
  await expect(spinner.locator('rect')).toHaveAttribute('fill', '#3366ff');
});
