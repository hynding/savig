import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORMAT_MAJOR, FORMAT_VERSION, SAVIG_VERSION, compareSemver, formatSemver, parseSemver } from './version';
import { createProject } from './project';

const root = join(__dirname, '../../..');
const pkgVersion = (rel: string) => (JSON.parse(readFileSync(join(root, rel), 'utf8')) as { version: string }).version;

describe('parseSemver', () => {
  it('reads strict MAJOR.MINOR.PATCH', () => {
    expect(parseSemver('13.2.7')).toEqual({ major: 13, minor: 2, patch: 7 });
    expect(parseSemver('0.0.0')).toEqual({ major: 0, minor: 0, patch: 0 });
  });

  it('rejects anything else', () => {
    for (const bad of ['13', '13.0', '13.0.0-beta', 'v1.0.0', '01.0.0', '1.0.0 ', '', '1.2.3.4', '9999999999.0.0']) {
      expect(parseSemver(bad)).toBeNull();
    }
    for (const bad of [13, null, undefined, {}, ['1.0.0']]) expect(parseSemver(bad)).toBeNull();
  });

  it('round-trips through formatSemver', () => {
    expect(formatSemver(parseSemver('4.10.2')!)).toBe('4.10.2');
  });
});

describe('compareSemver', () => {
  const c = (a: string, b: string) => Math.sign(compareSemver(parseSemver(a)!, parseSemver(b)!));
  it('orders by major, then minor, then patch, numerically', () => {
    expect(c('1.0.0', '1.0.0')).toBe(0);
    expect(c('2.0.0', '1.9.9')).toBe(1);
    expect(c('1.10.0', '1.9.0')).toBe(1);
    expect(c('1.0.1', '1.0.2')).toBe(-1);
  });
});

describe('versions stay in step', () => {
  it('FORMAT_MAJOR is the major of FORMAT_VERSION, and new projects carry it', () => {
    expect(parseSemver(FORMAT_VERSION)?.major).toBe(FORMAT_MAJOR);
    expect(createProject().meta.version).toBe(FORMAT_MAJOR);
  });

  it('SAVIG_VERSION matches the root and desktop package.json (pnpm version:set keeps them equal)', () => {
    expect(parseSemver(SAVIG_VERSION)).not.toBeNull();
    expect(pkgVersion('package.json')).toBe(SAVIG_VERSION);
    expect(pkgVersion('apps/desktop/package.json')).toBe(SAVIG_VERSION);
  });

  it('new projects carry no file stamps (saves add them)', () => {
    const meta = createProject().meta;
    expect('format' in meta || 'savedWith' in meta).toBe(false);
  });
});
