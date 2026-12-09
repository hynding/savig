// Renders build/icon.svg to build/icon.png (1024 px), the source electron-builder turns into the
// macOS .icns and Windows .ico. Run after changing the SVG: node scripts/make-icon.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../packages/core/package.json', import.meta.url));
const { Resvg } = require('@resvg/resvg-js');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const png = new Resvg(readFileSync(here('../build/icon.svg'), 'utf8'), { fitTo: { mode: 'width', value: 1024 } }).render().asPng();
writeFileSync(here('../build/icon.png'), png);
console.log(`build/icon.png: ${png.length} bytes`);
