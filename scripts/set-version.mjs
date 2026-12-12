#!/usr/bin/env node
// Set the Savig app version everywhere it lives: SAVIG_VERSION in packages/engine/src/version.ts
// and the root and desktop package.json. Usage: pnpm version:set 1.2.0
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const next = process.argv[2];
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(next ?? '')) {
  console.error('usage: pnpm version:set <major.minor.patch>');
  process.exit(2);
}

const versionTs = join(root, 'packages/engine/src/version.ts');
const src = readFileSync(versionTs, 'utf8');
const updated = src.replace(/export const SAVIG_VERSION = '[^']*';/, `export const SAVIG_VERSION = '${next}';`);
if (updated === src && !src.includes(`SAVIG_VERSION = '${next}'`)) {
  console.error('could not find SAVIG_VERSION in packages/engine/src/version.ts');
  process.exit(1);
}
writeFileSync(versionTs, updated);

for (const rel of ['package.json', 'apps/desktop/package.json']) {
  const file = join(root, rel);
  const json = readFileSync(file, 'utf8');
  writeFileSync(file, json.replace(/("version":\s*")[^"]*(")/, `$1${next}$2`));
}
console.log(`Savig version set to ${next}.`);
