import { test, expect } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDesktop, launchDesktop } from './launch';

// Live agent bridge (roadmap 15 slice 8): with agent connections allowed, an agent's edit of the
// open document lands as one named History step the user can undo, and turning it off closes it.
test('an agent edit over the bridge becomes a named, undoable History step', async () => {
  const infoFile = path.join(mkdtempSync(path.join(tmpdir(), 'savig-agent-')), 'agent-bridge.json');
  const { app, page } = await launchDesktop({ SAVIG_AGENT_BRIDGE: '1', SAVIG_AGENT_BRIDGE_FILE: infoFile });
  try {
    await expect.poll(() => existsSync(infoFile)).toBe(true);
    const info = JSON.parse(readFileSync(infoFile, 'utf8')) as { port: number; token: string };
    const url = `http://127.0.0.1:${info.port}`;
    const headers = { authorization: `Bearer ${info.token}`, 'content-type': 'application/json' };

    // The user draws a rectangle.
    await page.getByRole('group', { name: 'Tools' }).getByRole('button', { name: 'Rectangle', exact: true }).click();
    const box = (await page.locator('section[aria-label="Stage"] svg').first().boundingBox())!;
    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + 160, { steps: 4 });
    await page.mouse.up();
    const rect = page.locator('section[aria-label="Stage"] [data-savig-object] rect').first();
    const before = (await rect.boundingBox())!;

    // The agent reads the document and moves the rectangle.
    const doc = (await (await fetch(`${url}/v1/document`, { headers })).json()) as { revision: number; project: { objects: Array<{ base: { x: number } }> } };
    expect(doc.project.objects).toHaveLength(1);
    doc.project.objects[0].base.x += 200;
    const applied = await fetch(`${url}/v1/document`, { method: 'POST', headers, body: JSON.stringify({ baseRevision: doc.revision, project: doc.project, label: 'move box' }) });
    expect(applied.status).toBe(200);
    await expect.poll(async () => (await rect.boundingBox())!.x).toBeGreaterThan(before.x + 50);
    const history = page.getByTestId('history-panel');
    await history.getByTestId('history-toggle').click();
    await expect(history.getByText('Agent: move box')).toBeVisible();

    // A stale edit is refused; the user's undo takes the agent's step back.
    const stale = await fetch(`${url}/v1/document`, { method: 'POST', headers, body: JSON.stringify({ baseRevision: doc.revision, project: doc.project, label: 'again' }) });
    expect(stale.status).toBe(409);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await expect.poll(async () => Math.abs((await rect.boundingBox())!.x - before.x)).toBeLessThan(2);

    // Help > Allow AI Agent Connections is on; turning it off stops the bridge.
    const helpItem = () =>
      app.evaluate(({ Menu }) => {
        const item = Menu.getApplicationMenu()!.items.find((i) => i.role === 'help')!.submenu!.items.find((i) => i.label === 'Allow AI Agent Connections');
        return item ? { checked: item.checked } : null;
      });
    expect(await helpItem()).toEqual({ checked: true });
    await app.evaluate(({ Menu, BrowserWindow }) => {
      const item = Menu.getApplicationMenu()!.items.find((i) => i.role === 'help')!.submenu!.items.find((i) => i.label === 'Allow AI Agent Connections')!;
      item.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never);
    });
    await expect.poll(() => existsSync(infoFile)).toBe(false);
    await expect.poll(async () => (await helpItem())?.checked).toBe(false);
    await expect(fetch(`${url}/v1/ping`, { headers })).rejects.toThrow();
  } finally {
    await closeDesktop(app);
  }
});
