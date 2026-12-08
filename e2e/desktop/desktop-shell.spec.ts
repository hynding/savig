import { test, expect } from '@playwright/test';
import { closeDesktop, launchDesktop } from './launch';

test('desktop shell serves the editor from app:// with no Node in the page', async () => {
  const { app, page } = await launchDesktop();
  try {
    await expect(page).toHaveURL('app://savig/index.html');
    await expect(page.getByRole('button', { name: 'Open', exact: true })).toBeVisible();

    const env = await page.evaluate(() => {
      const w = window as unknown as { savigDesktop?: { platform: string; versions: { electron: string } }; require?: unknown; process?: unknown };
      return {
        bridge: w.savigDesktop ? { platform: w.savigDesktop.platform, electron: w.savigDesktop.versions.electron } : null,
        hasRequire: typeof w.require !== 'undefined',
        hasProcess: typeof w.process !== 'undefined',
      };
    });
    expect(env.bridge?.platform).toBe(process.platform);
    expect(env.bridge?.electron).toMatch(/^\d+\./);
    expect(env.hasRequire).toBe(false);
    expect(env.hasProcess).toBe(false);

    // Window security settings, read from the main process.
    const prefs = await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents;
      const p = (wc as unknown as { getLastWebPreferences(): Record<string, unknown> }).getLastWebPreferences();
      return { contextIsolation: p.contextIsolation, sandbox: p.sandbox, nodeIntegration: p.nodeIntegration };
    });
    expect(prefs).toEqual({ contextIsolation: true, sandbox: true, nodeIntegration: false });

    // The CSP header is on the document, and a path-traversal request is refused.
    const probe = await page.evaluate(async () => {
      const doc = await fetch('/index.html');
      const escape = await fetch('/..%2f..%2fpackage.json');
      return { csp: doc.headers.get('content-security-policy'), escapeStatus: escape.status };
    });
    expect(probe.csp).toContain("default-src 'self'");
    expect(probe.escapeStatus).toBe(404);
  } finally {
    await closeDesktop(app);
  }
});

test('external links open in the system browser, not a new app window', async () => {
  const { app, page } = await launchDesktop();
  try {
    await app.evaluate(({ shell }) => {
      (globalThis as unknown as { opened: string[] }).opened = [];
      shell.openExternal = async (url: string) => {
        (globalThis as unknown as { opened: string[] }).opened.push(url);
      };
    });
    await page.evaluate(() => window.open('https://example.com/docs', '_blank'));
    await page.evaluate(() => window.open('file:///etc/passwd', '_blank'));
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual(['https://example.com/docs']);
    expect(app.windows()).toHaveLength(1);
  } finally {
    await closeDesktop(app);
  }
});
