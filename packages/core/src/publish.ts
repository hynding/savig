// HTML publish settings (roadmap 17, spec 2026-12-15-html-publish-settings), agent surface: the
// same `Project.publish.html` the editor's Export HTML dialog writes. Fail loud on bad values.
import { cleanHtmlPublishSettings } from '@savig/services';
import type { HtmlPublishSettings, Project } from '@savig/engine';

/** A settings patch: a value sets the field, null clears it, absent leaves it. */
export type HtmlPublishPatch = { [K in keyof HtmlPublishSettings]?: HtmlPublishSettings[K] | null };

const KEYS = ['scale', 'align', 'background', 'autoplay', 'loop', 'posterTime', 'preloader', 'title', 'separateFiles', 'description', 'reducedMotion'] as const;

/** Merge `patch` into the document's HTML publish settings (`replace: true` starts from none).
 *  Empty settings remove `publish` so the export is the plain page again. */
export function setPublishSettings(project: Project, patch: HtmlPublishPatch, opts: { replace?: boolean } = {}): Project {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('savig/core: setPublishSettings needs a settings object');
  const unknown = Object.keys(patch).filter((k) => !(KEYS as readonly string[]).includes(k));
  if (unknown.length) throw new Error(`savig/core: unknown publish setting(s) ${unknown.join(', ')} (known: ${KEYS.join(', ')})`);
  const next: Record<string, unknown> = opts.replace ? {} : { ...project.publish?.html };
  for (const k of KEYS) {
    const v = patch[k];
    if (v === undefined) continue;
    if (v === null) {
      delete next[k];
      continue;
    }
    const one = cleanHtmlPublishSettings({ [k]: v }) as Record<string, unknown> | undefined;
    if (!one || one[k] === undefined) throw new Error(`savig/core: invalid publish setting ${k}=${JSON.stringify(v)}`);
    next[k] = one[k];
  }
  const html = cleanHtmlPublishSettings(next);
  const out = { ...project };
  if (html) out.publish = { ...project.publish, html };
  else delete out.publish;
  return out;
}

/** The document's HTML publish settings ({} when none). */
export function publishSettingsOf(project: Project): HtmlPublishSettings {
  return { ...project.publish?.html };
}

/** describe: "Publish (HTML): scale fill · no autoplay (poster 1.5s) · …", or nothing. */
export function describePublish(project: Project): string[] {
  const h = project.publish?.html;
  if (!h) return [];
  const parts = [
    h.scale && h.scale !== 'fit' ? `scale ${h.scale}${h.scale === 'none' && h.align === 'top-left' ? ' top-left' : ''}` : '',
    h.background ? `background ${h.background}` : '',
    h.autoplay === false ? `click to play${h.posterTime ? ` (poster ${h.posterTime}s)` : ''}` : '',
    h.loop !== undefined ? `loop ${h.loop ? 'on' : 'off'}` : '',
    h.preloader ? 'preloader' : '',
    h.title ? `title ${JSON.stringify(h.title)}` : '',
    h.separateFiles ? 'separate data files' : '',
  ].filter(Boolean);
  return parts.length ? [`Publish (HTML): ${parts.join(' · ')}`] : [];
}
