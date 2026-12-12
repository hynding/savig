import { test, expect } from '@playwright/test';

// Notes, tags and timeline markers (roadmap 15 slice 7): the Inspector edits an object's notes and
// tags, the document's notes with nothing selected, and timeline markers that show on the ruler.
test('object notes and tags, document notes, and a timeline marker', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  const svg = page.locator('section[aria-label="Stage"] svg').first();
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 140);
  await page.mouse.up();

  const notes = page.getByLabel('Notes text', { exact: true });
  await notes.fill('Placeholder for the client logo');
  const tags = page.getByLabel('Notes tags', { exact: true });
  await tags.click(); // blur the notes: one commit
  await tags.fill('logo,  TODO , logo');
  await tags.press('Enter');
  await expect(tags).toHaveValue('logo, TODO');
  const history = page.getByTestId('history-panel');
  await history.getByTestId('history-toggle').click();
  await expect(history.getByTestId('history-row-2')).toHaveText('Set object notes');
  await expect(history.getByTestId('history-row-3')).toHaveText('Set object notes');

  // Nothing selected: the document's notes and the markers list.
  const deselect = async () => {
    await page.keyboard.press('Escape'); // the select tool
    await page.mouse.click(box.x + 400, box.y + 300); // empty stage
  };
  await deselect();
  const docNotes = page.getByTestId('notes-document').getByLabel('Notes text', { exact: true });
  await expect(docNotes).toBeVisible();
  await docNotes.fill('15 second pitch');
  await page.getByTestId('notes-document').getByLabel('Notes tags', { exact: true }).click();

  await page.getByTestId('timeline-ruler').click({ position: { x: 100, y: 5 } });
  await page.getByRole('button', { name: 'Add marker', exact: true }).click();
  const flag = page.getByTestId('timeline-marker');
  await expect(flag).toHaveText('Marker 1');
  const label = page.getByLabel('Marker label');
  await label.fill('beat');
  await label.press('Enter');
  await expect(flag).toHaveText('beat');

  // Clicking the flag brings the playhead back to it after a scrub elsewhere.
  const title = await flag.getAttribute('title');
  await page.getByTestId('timeline-ruler').click({ position: { x: 300, y: 5 } });
  await flag.click();
  await expect(page.getByLabel('Marker time')).toHaveValue(title!.match(/\(([\d.]+)s\)/)![1]);

  // Reselecting the shape shows its notes again; undo takes the marker rename back.
  await page.mouse.click(box.x + 110, box.y + 100);
  await expect(page.getByLabel('Notes text', { exact: true })).toHaveValue('Placeholder for the client logo');
  await deselect();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(flag).toHaveText('Marker 1');
});
