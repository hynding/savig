import { test as setup } from '@playwright/test';
import { execSync } from 'node:child_process';
import { DESKTOP_DIR } from './launch';

// Build the renderer (React app, desktop mode) and the main/preload bundles before any desktop spec.
setup('build the desktop app', () => {
  setup.setTimeout(300_000);
  execSync('pnpm build', { cwd: DESKTOP_DIR, stdio: 'inherit' });
});
