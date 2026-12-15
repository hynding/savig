// Find & Replace (roadmap 17 slice 5, spec 2026-12-15-find-replace-design). Pure search over a
// project: text content, fonts, colors (with a tolerance) and names (objects, library items,
// scenes), in one scene or all of them. Shared by the editor's Find and Replace panel and the
// agents' find_replace tool, so both report the same hits.
//
// Every searchable value is a "site": where it lives (scene, symbol path, object, asset) plus a
// getter and a setter. Find reads the sites; replace clones the project, walks the same sites over
// the clone and writes them. A color painted from a live global swatch is reported but never
// rewritten, so the swatch link is not broken (recolor the swatch instead).
import { formatHex, parseHex } from './color';
import { setTextContent } from './richText';
import { projectScenes } from './scenes';
import { linkedSwatch } from './swatches';
import type { Asset, Gradient, Project, SceneObject, TextAsset, VectorAsset } from './types';

export type FindKind = 'text' | 'font' | 'color' | 'name';
export const FIND_KINDS: readonly FindKind[] = ['text', 'font', 'color', 'name'];

export interface FindQuery {
  kind: FindKind;
  /** Text, font name or name to look for; for `color`, a hex color. */
  find: string;
  matchCase?: boolean;
  wholeWord?: boolean;
  /** `find` is a regular expression (text, font, name). */
  regex?: boolean;
  /** Color only: the largest per-channel difference (0..255) that still matches. Default 0. */
  tolerance?: number;
  /** A scene id to search only that scene (and the symbols it shows); absent = every scene. */
  sceneId?: string;
}

export interface FindHit {
  /** Stable within one project version: pass it back to replace just this hit. */
  id: string;
  kind: FindKind;
  /** Human label: `Text "Hello…"`, `Fill of "Box"`, `Library item "Bird"`. */
  label: string;
  /** The current value of the site (text content, font, color, name). */
  value: string;
  /** How many matches the value holds (colors: 1). */
  matches: number;
  /** Where to go to see it: the scene, the symbols to enter (outermost first) and the object. */
  sceneId?: string;
  path?: string[];
  objectId?: string;
  assetId?: string;
  /** The live global swatch this color is painted from: reported, never replaced. */
  swatch?: string;
}

interface Site {
  id: string;
  /** Text content: replace match by match so styles stay on their characters. */
  replace?(re: RegExp, replacement: string): void;
  kind: FindKind;
  label: string;
  get(): string;
  set(v: string): void;
  where: Pick<FindHit, 'sceneId' | 'path' | 'objectId' | 'assetId'>;
  swatch?: string;
}

const MAX_TOLERANCE = 255;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The pattern a text/font/name query matches with (global). Throws on an invalid regex. */
export function findPattern(q: FindQuery): RegExp {
  const body = q.regex ? q.find : escapeRegExp(q.find);
  const src = q.wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])` : body;
  return new RegExp(src, `gu${q.matchCase ? '' : 'i'}`);
}

/** Problems with a query before searching ('' = fine). */
export function findQueryError(q: FindQuery): string {
  if (!FIND_KINDS.includes(q.kind)) return `unknown kind "${String(q.kind)}"`;
  if (typeof q.find !== 'string' || q.find === '') return 'nothing to find';
  if (q.kind === 'color') {
    if (!parseHex(q.find)) return `"${q.find}" is not a hex color`;
    const t = q.tolerance ?? 0;
    if (!(typeof t === 'number' && t >= 0 && t <= MAX_TOLERANCE)) return `tolerance must be 0..${MAX_TOLERANCE}`;
    return '';
  }
  try {
    const re = findPattern(q);
    if (re.test('')) return 'the pattern matches empty text';
  } catch (e) {
    return `invalid pattern: ${(e as Error).message}`;
  }
  return '';
}

function countMatches(re: RegExp, s: string): number {
  re.lastIndex = 0;
  return [...s.matchAll(re)].length;
}

function colorMatches(q: FindQuery, value: string): boolean {
  const a = parseHex(q.find);
  const b = parseHex(value);
  if (!a || !b) return false;
  const t = q.tolerance ?? 0;
  return Math.abs(a.r - b.r) <= t && Math.abs(a.g - b.g) <= t && Math.abs(a.b - b.b) <= t;
}

/** `String.replace`'s `$` patterns for one match: $$, $&, $1..$99, $<name>. */
function expandReplacement(m: RegExpMatchArray, replacement: string): string {
  return replacement.replace(/\$(\$|&|\d{1,2}|<([^>]*)>)/g, (all, tok: string, name: string | undefined) => {
    if (tok === '$') return '$';
    if (tok === '&') return m[0];
    if (name !== undefined) return m.groups?.[name] ?? '';
    const n = Number(tok);
    return n >= 1 && n < m.length ? (m[n] ?? '') : all;
  });
}

function short(s: string, max = 40): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

interface Placement {
  sceneId: string;
  path: string[];
  object: SceneObject;
}

/** Every object shown in scope, with where it sits (root objects first, then symbol contents). */
function placements(project: Project, sceneId: string | undefined): Placement[] {
  const out: Placement[] = [];
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  for (const scene of projectScenes(project)) {
    if (sceneId !== undefined && scene.id !== sceneId) continue;
    const seen = new Set<string>();
    const queue: { objects: SceneObject[]; path: string[] }[] = [{ objects: scene.objects, path: [] }];
    while (queue.length) {
      const { objects, path } = queue.shift()!;
      for (const o of objects) {
        out.push({ sceneId: scene.id, path, object: o });
        const a = o.isGroup ? undefined : assets.get(o.assetId);
        if (a?.kind === 'symbol' && !seen.has(a.id)) {
          seen.add(a.id);
          queue.push({ objects: a.objects, path: [...path, a.id] });
        }
      }
    }
  }
  return out;
}

function gradientSites(g: Gradient | undefined, base: string, label: string, where: Site['where']): Site[] {
  if (!g) return [];
  return g.stops.map((s, i) => ({
    id: `${base}.stop${i}`,
    kind: 'color' as const,
    label: `${label} gradient stop ${i + 1}`,
    get: () => s.color,
    set: (v: string) => {
      s.color = v;
    },
    where,
  }));
}

/** All searchable sites of `kind` in scope, over `project` (setters write into it). */
function sites(project: Project, kind: FindKind, sceneId: string | undefined): Site[] {
  const out: Site[] = [];
  const placed = placements(project, sceneId);
  const firstUse = new Map<string, Placement>();
  for (const p of placed) if (!p.object.isGroup && !firstUse.has(p.object.assetId)) firstUse.set(p.object.assetId, p);
  const whereOf = (assetId: string): Site['where'] => {
    const p = firstUse.get(assetId);
    return p ? { sceneId: p.sceneId, path: p.path, objectId: p.object.id, assetId } : { assetId };
  };
  const objName = (assetId: string, fallback: string) => {
    const p = firstUse.get(assetId);
    return p ? p.object.name : fallback;
  };
  const indexOf = new Map(project.assets.map((a, i) => [a.id, i]));
  const inScope = (a: Asset) => sceneId === undefined || firstUse.has(a.id);

  if (kind === 'name') {
    for (const p of placed) {
      const o = p.object;
      out.push({
        id: `object:${p.sceneId}:${p.path.join('/')}:${o.id}`,
        kind,
        label: `${p.path.length ? 'Symbol object' : 'Object'} "${short(o.name)}"`,
        get: () => o.name,
        set: (v) => {
          o.name = v;
        },
        where: { sceneId: p.sceneId, path: p.path, objectId: o.id },
      });
    }
    for (const a of project.assets) {
      if (!inScope(a)) continue;
      out.push({ id: `asset:${a.id}`, kind, label: `Library item "${short(a.name)}"`, get: () => a.name, set: (v) => {
        a.name = v;
      }, where: whereOf(a.id) });
    }
    if (project.scenes) {
      for (const s of project.scenes) {
        if (sceneId !== undefined && s.id !== sceneId) continue;
        out.push({ id: `scene:${s.id}`, kind, label: `Scene "${short(s.name)}"`, get: () => s.name, set: (v) => {
          s.name = v;
        }, where: { sceneId: s.id } });
      }
    }
    return out;
  }

  for (const a of project.assets) {
    if (!inScope(a)) continue;
    if (a.kind === 'text') {
      const name = objName(a.id, a.name);
      const text = (): TextAsset => project.assets[indexOf.get(a.id)!] as TextAsset;
      if (kind === 'text') {
        out.push({ id: `text:${a.id}`, kind, label: `Text "${short(a.content)}"`, get: () => text().content, set: (v) => {
          project.assets[indexOf.get(a.id)!] = setTextContent(text(), v);
        }, replace: (re, replacement) => {
          re.lastIndex = 0;
          const matches = [...text().content.matchAll(re)];
          let t = text();
          for (const m of matches.reverse()) {
            const at = m.index!;
            t = setTextContent(t, t.content.slice(0, at) + expandReplacement(m, replacement) + t.content.slice(at + m[0].length));
          }
          project.assets[indexOf.get(a.id)!] = t;
        }, where: whereOf(a.id) });
      } else if (kind === 'font') {
        out.push({ id: `font:${a.id}`, kind, label: `Font of "${short(name)}"`, get: () => text().fontFamily ?? '', set: (v) => {
          text().fontFamily = v;
        }, where: whereOf(a.id) });
        (a.styles ?? []).forEach((r, i) => {
          if (r.fontFamily === undefined) return;
          out.push({ id: `font:${a.id}.style${i}`, kind, label: `Font of "${short(name)}" characters ${r.start}-${r.end}`, get: () => r.fontFamily ?? '', set: (v) => {
            r.fontFamily = v;
          }, where: whereOf(a.id) });
        });
      } else {
        for (const paint of ['fill', 'stroke'] as const) {
          if (a[paint] === undefined) continue;
          const sw = linkedSwatch(project, a, paint);
          out.push({ id: `color:${a.id}.${paint}`, kind, label: `${paint === 'fill' ? 'Fill' : 'Stroke'} of text "${short(name)}"`, get: () => a[paint] ?? '', set: (v) => {
            a[paint] = v;
          }, where: whereOf(a.id), ...(sw ? { swatch: sw.name ?? sw.color } : {}) });
        }
        (a.styles ?? []).forEach((r, i) => {
          if (r.fill === undefined) return;
          out.push({ id: `color:${a.id}.style${i}`, kind, label: `Fill of "${short(name)}" characters ${r.start}-${r.end}`, get: () => r.fill ?? '', set: (v) => {
            r.fill = v;
          }, where: whereOf(a.id) });
        });
      }
    } else if (a.kind === 'vector' && kind === 'color') {
      const v: VectorAsset = a;
      const name = objName(a.id, a.name);
      for (const paint of ['fill', 'stroke'] as const) {
        const sw = linkedSwatch(project, v, paint);
        out.push({ id: `color:${a.id}.${paint}`, kind, label: `${paint === 'fill' ? 'Fill' : 'Stroke'} of "${short(name)}"`, get: () => v.style[paint], set: (c) => {
          v.style[paint] = c;
        }, where: whereOf(a.id), ...(sw ? { swatch: sw.name ?? sw.color } : {}) });
      }
      out.push(...gradientSites(v.style.fillGradient, `color:${a.id}.fillGradient`, `Fill of "${short(name)}"`, whereOf(a.id)));
      out.push(...gradientSites(v.style.strokeGradient, `color:${a.id}.strokeGradient`, `Stroke of "${short(name)}"`, whereOf(a.id)));
    }
  }

  if (kind === 'color') {
    // Animated colors live on the object (keyframe values and gradient snapshots).
    for (const p of placed) {
      const o = p.object;
      const where = { sceneId: p.sceneId, path: p.path, objectId: o.id };
      const base = `color:obj:${p.sceneId}:${p.path.join('/')}:${o.id}`;
      for (const [prop, track] of Object.entries(o.colorTracks ?? {})) {
        (track ?? []).forEach((k, i) => {
          out.push({ id: `${base}.${prop}${i}`, kind, label: `${prop === 'fill' ? 'Fill' : 'Stroke'} key at ${+k.time.toFixed(3)}s on "${short(o.name)}"`, get: () => k.value, set: (c) => {
            k.value = c;
          }, where });
        });
      }
      for (const [prop, track] of Object.entries(o.gradientTracks ?? {})) {
        (track ?? []).forEach((k, i) => {
          out.push(...gradientSites(k.gradient, `${base}.${prop}Gradient${i}`, `${prop === 'fill' ? 'Fill' : 'Stroke'} key at ${+k.time.toFixed(3)}s on "${short(o.name)}"`, where));
        });
      }
    }
  }
  return out;
}

function matchCount(q: FindQuery, value: string, re: RegExp | null): number {
  if (q.kind === 'color') return colorMatches(q, value) ? 1 : 0;
  return re ? countMatches(re, value) : 0;
}

/** Every hit of `q` in `project`, in document order. Throws on an invalid query. */
export function findInProject(project: Project, q: FindQuery): FindHit[] {
  const err = findQueryError(q);
  if (err) throw new Error(err);
  const re = q.kind === 'color' ? null : findPattern(q);
  const hits: FindHit[] = [];
  for (const s of sites(project, q.kind, q.sceneId)) {
    const value = s.get();
    const matches = matchCount(q, value, re);
    if (!matches) continue;
    hits.push({ id: s.id, kind: s.kind, label: s.label, value, matches, ...s.where, ...(s.swatch !== undefined ? { swatch: s.swatch } : {}) });
  }
  return hits;
}

export interface ReplaceResult {
  project: Project;
  /** Sites rewritten. */
  replaced: number;
  /** Swatch-linked colors left alone (recolor the swatch instead). */
  skipped: FindHit[];
}

/** Replace `q`'s matches with `replacement` (text: `$1`-style groups work with `regex`; color: a
 *  hex color). `onlyIds` limits it to those hits. Returns the project unchanged when nothing
 *  matched. Name replacements never leave a name empty. */
export function replaceInProject(project: Project, q: FindQuery, replacement: string, onlyIds?: readonly string[]): ReplaceResult {
  const err = findQueryError(q);
  if (err) throw new Error(err);
  if (typeof replacement !== 'string') throw new Error('replacement must be a string');
  let color = '';
  if (q.kind === 'color') {
    const rgb = parseHex(replacement);
    if (!rgb) throw new Error(`"${replacement}" is not a hex color`);
    color = formatHex(rgb);
  }
  const only = onlyIds ? new Set(onlyIds) : null;
  const hits = findInProject(project, q).filter((h) => !only || only.has(h.id));
  const skipped = hits.filter((h) => h.swatch !== undefined);
  const todo = new Set(hits.filter((h) => h.swatch === undefined).map((h) => h.id));
  if (todo.size === 0) return { project, replaced: 0, skipped };
  const next = structuredClone(project);
  const re = q.kind === 'color' ? null : findPattern(q);
  let replaced = 0;
  for (const s of sites(next, q.kind, q.sceneId)) {
    if (!todo.has(s.id)) continue;
    const before = s.get();
    let after: string;
    if (q.kind === 'color') after = color;
    else if (s.replace) {
      s.replace(re!, replacement);
      if (s.get() !== before) replaced++;
      continue;
    } else {
      re!.lastIndex = 0;
      after = before.replace(re!, replacement);
      if (q.kind === 'name' && after.trim() === '') continue;
    }
    if (after === before) continue;
    s.set(after);
    replaced++;
  }
  return { project: replaced ? next : project, replaced, skipped };
}
