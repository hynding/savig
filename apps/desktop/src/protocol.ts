// The app:// protocol that serves the renderer build. Pure helpers (no Electron import) so the
// path and header rules are unit-tested in Node.
import path from 'node:path';

/** The scheme and host the renderer loads from: app://savig/index.html. A standard, secure
 *  custom scheme gives the page a real origin, so fetch, module workers and wasm (ffmpeg) work
 *  the same as on the web, without file:// quirks. */
export const APP_SCHEME = 'app';
export const APP_HOST = 'savig';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const APP_INDEX_URL = `${APP_ORIGIN}/index.html`;

/** CSP for every app:// response. `wasm-unsafe-eval` is for ffmpeg.wasm; blob:/data: cover
 *  imported bitmaps, audio and thumbnails; https: in connect-src keeps optional cloud save able
 *  to reach its backend. No remote scripts, no plugins, no inline script. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob: https:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.savig': 'application/zip',
  '.zip': 'application/zip',
  '.map': 'application/json',
};

export function mimeFor(filePath: string): string {
  return MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

/** Maps an app:// request URL to a file inside `rootDir`, or null when the URL is not ours or
 *  would escape the root (`..`, encoded separators, absolute paths). `/` serves index.html. */
export function resolveAppPath(requestUrl: string, rootDir: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (rel.includes('\0') || rel.includes('\\')) return null;
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

/** True for a URL the window may navigate to: the app itself, or the dev server in dev mode. */
export function isAllowedNavigation(target: string, devUrl: string | undefined): boolean {
  try {
    const url = new URL(target);
    // Compare scheme + host, not `origin`: Node's URL reports 'null' as the origin of a custom
    // scheme even where Chromium treats app://savig as a real one.
    if (url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST) return true;
    if (devUrl && url.origin === new URL(devUrl).origin) return true;
  } catch {
    return false;
  }
  return false;
}

/** Links the page tries to open in a new window go to the system browser only for http(s) and
 *  mailto; everything else is dropped. */
export function isExternalLink(target: string): boolean {
  try {
    const { protocol } = new URL(target);
    return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:';
  } catch {
    return false;
  }
}
