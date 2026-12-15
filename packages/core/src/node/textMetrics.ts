/** Node text metrics for Break Apart (roadmap 16): where each character of a text starts, and a
 *  text's filled outlines, both from resvg (the same renderer and system fonts as the Node PNG
 *  renders). resvg's `toString()` turns text into paths, one per differently-filled span, so
 *  colour-coding each character tells us which path is which. */
import { Resvg } from '@resvg/resvg-js';
import { getTextRunMeasurer, parsePathD, setTextRunMeasurer, type PathData, type PathNode, type ResolvedTextStyle } from '@savig/engine';
import {
  getTextCharMeasurer, getTextOutliner, setTextCharMeasurer, setTextOutliner,
  type TextMeasureInput, type TextOutlineRegion,
} from '@savig/interaction';

const MAX_CHARS = 2000;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function textAttrs(t: TextMeasureInput, anchor: boolean): string {
  const family = t.fontFamily ? ` font-family="${esc(t.fontFamily)}"` : '';
  const a = anchor && t.textAnchor ? ` text-anchor="${esc(t.textAnchor)}"` : '';
  return `x="0" y="0" font-size="${t.fontSize}"${family}${a} dominant-baseline="text-before-edge"`;
}

const code = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** Paths of a usvg dump, keyed by their fill colour. */
function pathsByFill(svg: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const re = /<path\b([^>]*)\/>/g;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    const fill = /\bfill="([^"]+)"/.exec(m[1])?.[1];
    const d = /\bd="([^"]+)"/.exec(m[1])?.[1];
    if (!fill || !d) continue;
    out.set(fill.toLowerCase(), [...(out.get(fill.toLowerCase()) ?? []), d]);
  }
  return out;
}

function minX(ds: string[]): number | null {
  let min = Infinity;
  for (const d of ds) {
    for (const c of parsePathD(d)) {
      if (c.type === 'Z') continue;
      min = Math.min(min, c.x);
      if (c.type === 'C') min = Math.min(min, c.x1, c.x2);
      if (c.type === 'Q') min = Math.min(min, c.x1);
    }
  }
  return Number.isFinite(min) ? min : null;
}

function dump(body: string, width: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.ceil(width))}" height="10">${body}</svg>`;
  return new Resvg(svg).toString();
}

/** Char starts (one per code point, plus the end) in the text's local x, after `textAnchor`. The
 *  ink of each character in the full line, minus its ink when set alone at x = 0, is where its
 *  advance starts. Blank characters take the midpoint of their neighbours. */
export function resvgCharStarts(t: TextMeasureInput): number[] | null {
  const chars = Array.from(t.content);
  if (chars.length === 0 || chars.length > MAX_CHARS || !(t.fontSize > 0)) return null;
  const line = `<text ${textAttrs(t, true)} xml:space="preserve">${chars.map((ch, i) => `<tspan fill="${code(i + 1)}">${esc(ch)}</tspan>`).join('')}</text>`;
  const alone = chars.map((ch, i) => `<text ${textAttrs(t, false)} fill="${code(0x800000 + i + 1)}">${esc(ch)}</text>`).join('');
  // A trailing probe glyph on a start-anchored copy marks the line's advance width W.
  const probe = `<text ${textAttrs(t, false)} xml:space="preserve">${chars.map((ch) => esc(ch)).join('')}<tspan fill="${code(0x7ffffe)}">H</tspan></text>`;
  const probeAlone = `<text ${textAttrs(t, false)} fill="${code(0x7fffff)}">H</text>`;
  let paths: Map<string, string[]>;
  try {
    paths = pathsByFill(dump(line + alone + probe + probeAlone, t.fontSize * chars.length * 2));
  } catch {
    return null;
  }
  const starts: (number | null)[] = chars.map((_, i) => {
    const full = minX(paths.get(code(i + 1)) ?? []);
    const solo = minX(paths.get(code(0x800000 + i + 1)) ?? []);
    return full !== null && solo !== null ? full - solo : null;
  });
  const probeFull = minX(paths.get(code(0x7ffffe)) ?? []);
  const probeSolo = minX(paths.get(code(0x7fffff)) ?? []);
  const width = probeFull !== null && probeSolo !== null ? probeFull - probeSolo : null;
  const x0 = width === null ? 0 : t.textAnchor === 'middle' ? -width / 2 : t.textAnchor === 'end' ? -width : 0;
  const end = width === null ? null : x0 + width;
  if (starts.every((s) => s === null) || end === null) return null;
  // Blanks (spaces) have no ink: spread them evenly between their inked neighbours.
  const known = [...starts, end];
  const filled = known.slice() as number[];
  for (let i = 0; i < chars.length; i++) {
    if (known[i] !== null) continue;
    let j = i;
    while (known[j] === null) j++; // known[chars.length] = end is never null here
    const lo = i > 0 ? filled[i - 1] : x0;
    const hi = known[j]!;
    const steps = j - i + (i > 0 ? 1 : 0);
    for (let k = i; k < j; k++) filled[k] = lo + ((hi - lo) * (k - i + (i > 0 ? 1 : 0))) / steps;
    i = j - 1;
  }
  return filled;
}

/** Absolute path commands -> Savig rings (one per subpath). Quadratics become cubics. */
export function pathDToRings(d: string): PathData[] {
  const rings: PathData[] = [];
  let nodes: PathNode[] = [];
  let closed = false;
  const flush = () => {
    if (nodes.length >= 2) {
      // A closing segment that returns to the start duplicates the first anchor: fold it in.
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (closed && nodes.length > 2 && Math.hypot(first.anchor.x - last.anchor.x, first.anchor.y - last.anchor.y) < 1e-6) {
        if (last.in) first.in = last.in;
        nodes.pop();
      }
      rings.push({ nodes, closed });
    }
    nodes = [];
    closed = false;
  };
  for (const c of parsePathD(d)) {
    if (c.type === 'M') {
      flush();
      nodes.push({ anchor: { x: c.x, y: c.y } });
    } else if (c.type === 'L') {
      nodes.push({ anchor: { x: c.x, y: c.y } });
    } else if (c.type === 'C' || c.type === 'Q') {
      const prev = nodes[nodes.length - 1];
      if (!prev) continue;
      const p0 = prev.anchor;
      const c1 = c.type === 'C' ? { x: c.x1, y: c.y1 } : { x: p0.x + ((c.x1 - p0.x) * 2) / 3, y: p0.y + ((c.y1 - p0.y) * 2) / 3 };
      const c2 = c.type === 'C' ? { x: c.x2, y: c.y2 } : { x: c.x + ((c.x1 - c.x) * 2) / 3, y: c.y + ((c.y1 - c.y) * 2) / 3 };
      prev.out = { x: c1.x - p0.x, y: c1.y - p0.y };
      nodes.push({ anchor: { x: c.x, y: c.y }, in: { x: c2.x - c.x, y: c2.y - c.y } });
    } else if (c.type === 'Z') {
      closed = true;
      flush();
    }
  }
  flush();
  return rings;
}

/** The text's filled outlines in its local coordinates (one region holding every glyph ring). */
export function resvgOutline(t: TextMeasureInput): TextOutlineRegion[] | null {
  if (!t.content.trim() || t.content.length > MAX_CHARS || !(t.fontSize > 0)) return null;
  let paths: Map<string, string[]>;
  try {
    paths = pathsByFill(dump(`<text ${textAttrs(t, true)} fill="#000000">${esc(t.content)}</text>`, t.fontSize * t.content.length * 2));
  } catch {
    return null;
  }
  const rings = (paths.get('#000000') ?? []).flatMap(pathDToRings).filter((r) => r.nodes.length >= 2);
  if (rings.length === 0) return null;
  return [{ path: rings[0], rings: rings.slice(1) }];
}

const runCache = new Map<string, number | null>();

/** Rich text (roadmap 17): the advance of a styled run (letter spacing excluded), from where a
 *  probe glyph lands after it compared with the probe set alone. */
export function resvgRunWidth(text: string, style: ResolvedTextStyle): number | null {
  if (text.length > MAX_CHARS || !(style.fontSize > 0)) return null;
  if (text === '') return 0;
  const key = `${style.fontSize}|${style.fontFamily ?? ''}|${style.bold ? 1 : 0}${style.italic ? 1 : 0}|${text}`;
  const hit = runCache.get(key);
  if (hit !== undefined) return hit;
  const attrs =
    `x="0" y="0" font-size="${style.fontSize}"${style.fontFamily ? ` font-family="${esc(style.fontFamily)}"` : ''}` +
    ` font-weight="${style.bold ? 'bold' : 'normal'}" font-style="${style.italic ? 'italic' : 'normal'}" dominant-baseline="text-before-edge"`;
  const line = `<text ${attrs} xml:space="preserve" fill="#000001">${esc(text)}<tspan fill="#000002">H</tspan></text>`;
  const alone = `<text ${attrs} fill="#000003">H</text>`;
  let w: number | null = null;
  try {
    const paths = pathsByFill(dump(line + alone, style.fontSize * (Array.from(text).length + 2) * 2));
    const a = minX(paths.get('#000002') ?? []);
    const b = minX(paths.get('#000003') ?? []);
    if (a !== null && b !== null) w = Math.max(0, a - b);
  } catch {
    w = null;
  }
  runCache.set(key, w);
  if (runCache.size > 4096) runCache.delete(runCache.keys().next().value!);
  return w;
}

/** Register the resvg measurer and outliner unless the host already registered its own. */
export function installNodeTextMetrics(): void {
  if (!getTextCharMeasurer()) setTextCharMeasurer(resvgCharStarts);
  if (!getTextOutliner()) setTextOutliner(resvgOutline);
  if (!getTextRunMeasurer()) setTextRunMeasurer(resvgRunWidth);
}
