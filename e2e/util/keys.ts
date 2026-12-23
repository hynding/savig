import { expect, type Page } from '@playwright/test';

/**
 * Press a shortcut right after `page.goto` and retry until `done` passes. The editor attaches its
 * window keydown listener in an effect, which can run after the load event Playwright's `goto`
 * waits for, so a key sent at once can arrive before anything listens (seen as flakes under
 * several workers). Use it only for the first shortcut of a spec, and only with a `done` check
 * that already passes once the key took effect, so a retry never presses it a second time.
 */
export async function pressFirstShortcut(page: Page, key: string, done: () => Promise<void>): Promise<void> {
  await expect(async () => {
    try {
      await done();
      return;
    } catch {
      // not yet: press (again) below
    }
    await page.keyboard.press(key);
    await done();
  }).toPass({ timeout: 15_000 });
}
