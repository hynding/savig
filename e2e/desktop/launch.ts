// Launches the built desktop app (apps/desktop/dist) under Playwright's Electron driver.
// The `desktop-build` setup project builds it first, so specs always run the current code.
import { _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DESKTOP_DIR = fileURLToPath(new URL('../../apps/desktop', import.meta.url));

export async function launchDesktop(env: Record<string, string> = {}): Promise<{ app: ElectronApplication; page: Page }> {
  const args = [DESKTOP_DIR];
  // Containers run as root, where Chromium's setuid sandbox can't start, and often have no
  // display server: use the headless Ozone backend there. A desktop session needs neither.
  if (process.platform === 'linux') {
    if (process.getuid?.() === 0) args.unshift('--no-sandbox');
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) args.unshift('--ozone-platform=headless');
  }
  // A fresh profile per launch, so autosave and settings from one test never leak into the next.
  const userData = mkdtempSync(path.join(tmpdir(), 'savig-profile-'));
  const app = await electron.launch({ args, env: { ...process.env, SAVIG_USER_DATA_DIR: userData, ...env } as Record<string, string> });
  const page = await app.firstWindow();
  return { app, page };
}
