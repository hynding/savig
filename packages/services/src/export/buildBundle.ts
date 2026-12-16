import type { HtmlPublishSettings, Project } from '@savig/engine';
import { accessibleTargets, soundAssetIds, stripAuthoringNotes } from '@savig/engine';
import { bytesToBase64 } from '../bytes';
import { MissingAssetError } from '../errors';
import { stableJson } from '../json';
import { cleanHtmlPublishSettings, PUBLISH_COLOR_RE } from '../persistence/sanitizePublish';
import { renderProjectDocument, renderSvgDocument } from './renderDocument';

export type AssetBinaries = Record<string, Uint8Array>;

export interface ExportFiles {
  'index.html': string;
  'savig-runtime.js': string;
  /** Publish setting `separateFiles`: the project and audio as JSON files beside index.html. */
  'savig-project.json'?: string;
  'savig-audio.json'?: string;
}

export function buildExportBundle(
  project: Project,
  binaries: AssetBinaries,
  runtimeJs: string,
  settings: HtmlPublishSettings | undefined = project.publish?.html,
): ExportFiles {
  // Notes, tags and markers are authoring metadata (roadmap 15 slice 7): never shipped.
  project = stripAuthoringNotes(project);
  // Publish settings shape the page; the player never needs them.
  if (project.publish !== undefined) {
    project = { ...project };
    delete project.publish;
  }
  const svg = project.scenes ? renderProjectDocument(project) : renderSvgDocument(project);

  // Collect base64 audio for every asset referenced by a clip (sorted for
  // byte-stability). Base64 inlining keeps the bundle openable via file://.
  const audioIds = soundAssetIds(project).sort();
  const audio: Record<string, string> = {};
  for (const id of audioIds) {
    const bytes = binaries[id];
    if (!bytes) throw new MissingAssetError(`Missing audio binary for asset "${id}".`);
    audio[id] = bytesToBase64(bytes);
  }

  const o = settings ? cleanHtmlPublishSettings(settings) ?? null : null;
  if (!o) {
    // No settings: the original bundle, byte for byte (parity).
    const html =
      `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8"/>\n` +
      `<title>${escapeHtml(project.meta.name)}</title>\n` +
      `<style>html,body{margin:0;height:100%;background:#111}svg{display:block;width:100%;height:100%}</style>\n` +
      `</head>\n<body>\n${svg}\n` +
      `<script id="savig-project" type="application/json">${safeJson(project)}</script>\n` +
      `<script id="savig-audio" type="application/json">${safeJson(audio)}</script>\n` +
      `<script src="savig-runtime.js"></script>\n` +
      `<script>SavigRuntime.create({\n` +
      `  svg: document.querySelector('svg'),\n` +
      `  project: JSON.parse(document.getElementById('savig-project').textContent),\n` +
      `  audio: JSON.parse(document.getElementById('savig-audio').textContent)\n` +
      `});</script>\n</body>\n</html>\n`;
    return { 'index.html': html, 'savig-runtime.js': runtimeJs };
  }
  return buildPublishedBundle(project, svg, audio, runtimeJs, o);
}

/** The CSS for the artboard's scale mode. The SVG keeps its viewBox; `preserveAspectRatio` does
 *  the fitting, so it applies to every scene. */
function scaleCss(project: Project, o: HtmlPublishSettings): { css: string; aspect: string | null } {
  const bg = cssColor(o.background) ?? '#111';
  const base = `html,body{margin:0;height:100%;background:${bg}}`;
  switch (o.scale ?? 'fit') {
    case 'fill':
      return { css: `${base}svg{display:block;width:100%;height:100%}`, aspect: 'xMidYMid slice' };
    case 'stretch':
      return { css: `${base}svg{display:block;width:100%;height:100%}`, aspect: 'none' };
    case 'none': {
      const size = `width:${project.meta.width}px;height:${project.meta.height}px`;
      return o.align === 'top-left'
        ? { css: `${base}svg{display:block;${size}}`, aspect: null }
        : { css: `${base}body{display:flex;align-items:center;justify-content:center}svg{display:block;flex:none;${size}}`, aspect: null };
    }
    default:
      return { css: `${base}svg{display:block;width:100%;height:100%}`, aspect: null };
  }
}

function buildPublishedBundle(project: Project, svg: string, audio: Record<string, string>, runtimeJs: string, o: HtmlPublishSettings): ExportFiles {
  const scaled = scaleCss(project, o);
  const aspect = scaled.aspect;
  // Keyboard focus on buttons and other focusable parts shows a ring (roadmap 19). Only when
  // something can take focus, so other pages stay byte-identical (parity).
  const focusable = accessibleTargets(project).some((t) => t.tabIndex !== undefined);
  const css = focusable ? `${scaled.css}svg [tabindex]:focus-visible{outline:2px solid #4c9ffe;outline-offset:2px}` : scaled.css;
  const markup = aspect ? svg.replace(/^(\s*<svg\b)/, `$1 preserveAspectRatio="${aspect}"`) : svg;
  const opts: string[] = [];
  if (o.autoplay === false) opts.push('autoplay: false');
  if (typeof o.loop === 'boolean') opts.push(`loop: ${o.loop}`);
  const mayPause = o.autoplay === false || o.reducedMotion === 'pause';
  if (mayPause && typeof o.posterTime === 'number' && Number.isFinite(o.posterTime) && o.posterTime > 0) opts.push(`posterTime: ${o.posterTime}`);
  if (o.reducedMotion === 'pause') opts.push(`reducedMotion: 'pause'`);
  // Screen readers name the whole picture after the page title, plus its description (roadmap 19).
  if (typeof o.description === 'string' && o.description.trim()) {
    const label = typeof o.title === 'string' && o.title.trim() ? o.title.trim() : project.meta.name;
    opts.push(`label: ${safeJson(label)}`, `description: ${safeJson(o.description.trim())}`);
  }
  const extra = opts.map((x) => `,\n  ${x}`).join('');
  const title = typeof o.title === 'string' && o.title.trim() ? o.title.trim() : project.meta.name;
  const preloader = o.preloader === true;
  const loaderCss = preloader
    ? `#savig-loader{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font:14px system-ui,sans-serif;color:#aaa;background:inherit}`
    : '';
  const loaderHtml = preloader ? `<div id="savig-loader" role="status">Loading…</div>\n` : '';
  const hideLoader = preloader ? `\n  var l = document.getElementById('savig-loader'); if (l) l.remove();` : '';
  const files: ExportFiles = { 'index.html': '', 'savig-runtime.js': runtimeJs };
  let data: string;
  let start: string;
  if (o.separateFiles) {
    files['savig-project.json'] = stableJson(project);
    files['savig-audio.json'] = stableJson(audio);
    data = '';
    start =
      `<script>Promise.all([fetch('savig-project.json'), fetch('savig-audio.json')])\n` +
      `  .then(function (r) { return Promise.all([r[0].json(), r[1].json()]); })\n` +
      `  .then(function (d) {\n` +
      `  SavigRuntime.create({\n  svg: document.querySelector('svg'),\n  project: d[0],\n  audio: d[1]${extra}\n  });${hideLoader}\n` +
      `  });</script>\n`;
  } else {
    data =
      `<script id="savig-project" type="application/json">${safeJson(project)}</script>\n` +
      `<script id="savig-audio" type="application/json">${safeJson(audio)}</script>\n`;
    start =
      `<script>SavigRuntime.create({\n` +
      `  svg: document.querySelector('svg'),\n` +
      `  project: JSON.parse(document.getElementById('savig-project').textContent),\n` +
      `  audio: JSON.parse(document.getElementById('savig-audio').textContent)${extra}\n` +
      `});${hideLoader}</script>\n`;
  }
  files['index.html'] =
    `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8"/>\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"/>\n` +
    `<title>${escapeHtml(title)}</title>\n` +
    `<style>${css}${loaderCss}</style>\n` +
    `</head>\n<body>\n${loaderHtml}${markup}\n${data}` +
    `<script src="savig-runtime.js"></script>\n${start}</body>\n</html>\n`;
  return files;
}

/** A CSS color from a publish setting, or null when it is not a plain color (no CSS injection). */
function cssColor(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return PUBLISH_COLOR_RE.test(t) ? t : null;
}

// Escape '<' so an embedded "</script>" (or "<!--") in any string value can't
// break out of the <script> block. JSON.parse decodes < back to '<', so
// the bundle reads identical data.
function safeJson(value: unknown): string {
  return stableJson(value).replace(/</g, '\\u003c');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
