// HTML publish settings (roadmap 17, spec 2026-12-15-html-publish-settings): keep only well-formed
// settings so a malformed or hostile file exports a sane bundle. Absent stays absent (parity).
import type { HtmlPublishSettings, Project } from '@savig/engine';

const SCALES = new Set(['fit', 'fill', 'stretch', 'none']);
const ALIGNS = new Set(['center', 'top-left']);
/** A plain CSS color: hex, a keyword, or rgb()/hsl() with numbers only. */
export const PUBLISH_COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|rgba|hsl|hsla)\([0-9.,%\s]+\))$/i;

export function cleanHtmlPublishSettings(v: unknown): HtmlPublishSettings | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const out: HtmlPublishSettings = {};
  if (typeof o.scale === 'string' && SCALES.has(o.scale)) out.scale = o.scale as HtmlPublishSettings['scale'];
  if (typeof o.align === 'string' && ALIGNS.has(o.align)) out.align = o.align as HtmlPublishSettings['align'];
  if (typeof o.background === 'string' && o.background.length <= 64 && PUBLISH_COLOR_RE.test(o.background.trim())) out.background = o.background.trim();
  if (typeof o.autoplay === 'boolean') out.autoplay = o.autoplay;
  if (typeof o.loop === 'boolean') out.loop = o.loop;
  if (typeof o.posterTime === 'number' && Number.isFinite(o.posterTime) && o.posterTime >= 0) out.posterTime = o.posterTime;
  if (typeof o.preloader === 'boolean') out.preloader = o.preloader;
  if (typeof o.title === 'string' && o.title.trim()) out.title = o.title.slice(0, 200);
  if (typeof o.separateFiles === 'boolean') out.separateFiles = o.separateFiles;
  // Roadmap 19: page description and the reduced-motion choice.
  if (typeof o.description === 'string' && o.description.trim()) out.description = o.description.slice(0, 2000);
  if (o.reducedMotion === 'play' || o.reducedMotion === 'pause') out.reducedMotion = o.reducedMotion;
  return Object.keys(out).length ? out : undefined;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function sanitizePublish(project: Project): Project {
  if (project.publish === undefined) return project;
  const html = cleanHtmlPublishSettings((project.publish as { html?: unknown } | null)?.html);
  if (html && sameJson(html, project.publish.html) && Object.keys(project.publish).length === 1) return project;
  const out = { ...project };
  if (html) out.publish = { html };
  else delete out.publish;
  return out;
}
