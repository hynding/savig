// Bundles the Electron main process and preload script to CommonJS with esbuild. The renderer is
// the React app's own Vite build (`pnpm build:renderer`), so nothing here touches UI code.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
};

await build({ ...common, entryPoints: [here('../src/main.ts')], outfile: here('../dist/main.cjs') });
// A sandboxed preload may only require('electron'), so it is bundled the same way.
await build({ ...common, entryPoints: [here('../src/preload.ts')], outfile: here('../dist/preload.cjs') });
