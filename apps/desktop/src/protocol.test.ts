import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY, isAllowedNavigation, isExternalLink, mimeFor, resolveAppPath } from './protocol';

const root = path.resolve('/opt/savig/renderer');

describe('resolveAppPath', () => {
  it('maps app://savig paths into the renderer folder', () => {
    expect(resolveAppPath('app://savig/index.html', root)).toBe(path.join(root, 'index.html'));
    expect(resolveAppPath('app://savig/assets/index-abc.js', root)).toBe(path.join(root, 'assets', 'index-abc.js'));
    expect(resolveAppPath('app://savig/frogger/frogger.savig?x=1#y', root)).toBe(path.join(root, 'frogger', 'frogger.savig'));
  });

  it('serves index.html for the root and folder URLs', () => {
    expect(resolveAppPath('app://savig/', root)).toBe(path.join(root, 'index.html'));
    expect(resolveAppPath('app://savig/frogger/', root)).toBe(path.join(root, 'frogger', 'index.html'));
  });

  it('decodes percent-escapes', () => {
    expect(resolveAppPath('app://savig/a%20b.png', root)).toBe(path.join(root, 'a b.png'));
  });

  it('never escapes the renderer folder', () => {
    for (const url of [
      'app://savig/../package.json',
      'app://savig/..%2f..%2fpackage.json',
      'app://savig/%2e%2e/%2e%2e/etc/passwd',
      'app://savig/assets/../../../etc/passwd',
    ]) {
      const resolved = resolveAppPath(url, root);
      if (resolved !== null) expect(resolved.startsWith(root + path.sep)).toBe(true);
    }
  });

  it('refuses backslashes, NUL bytes, bad escapes, other hosts and other schemes', () => {
    expect(resolveAppPath('app://savig/..%5c..%5cwin.ini', root)).toBeNull();
    expect(resolveAppPath('app://savig/a%00.js', root)).toBeNull();
    expect(resolveAppPath('app://savig/%E0%A4%A', root)).toBeNull();
    expect(resolveAppPath('app://evil/index.html', root)).toBeNull();
    expect(resolveAppPath('file:///etc/passwd', root)).toBeNull();
    expect(resolveAppPath('not a url', root)).toBeNull();
  });
});

describe('mimeFor', () => {
  it('knows the types the renderer build serves', () => {
    expect(mimeFor('x/index.html')).toMatch(/^text\/html/);
    expect(mimeFor('a.JS')).toMatch(/^text\/javascript/);
    expect(mimeFor('core.wasm')).toBe('application/wasm');
    expect(mimeFor('stick.savig')).toBe('application/zip');
    expect(mimeFor('unknown.bin')).toBe('application/octet-stream');
  });
});

describe('navigation rules', () => {
  it('allows only the app origin, plus the dev server in dev mode', () => {
    expect(isAllowedNavigation('app://savig/index.html', undefined)).toBe(true);
    expect(isAllowedNavigation('https://example.com/', undefined)).toBe(false);
    expect(isAllowedNavigation('http://localhost:5173/', undefined)).toBe(false);
    expect(isAllowedNavigation('http://localhost:5173/x', 'http://localhost:5173')).toBe(true);
    expect(isAllowedNavigation('garbage', undefined)).toBe(false);
  });

  it('opens only web and mail links externally', () => {
    expect(isExternalLink('https://example.com')).toBe(true);
    expect(isExternalLink('mailto:a@b.c')).toBe(true);
    expect(isExternalLink('file:///etc/passwd')).toBe(false);
    expect(isExternalLink('javascript:alert(1)')).toBe(false);
    expect(isExternalLink('smb://host/share')).toBe(false);
  });
});

describe('CSP', () => {
  it('blocks remote and inline script but allows wasm', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("'unsafe-eval'");
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");
  });
});
