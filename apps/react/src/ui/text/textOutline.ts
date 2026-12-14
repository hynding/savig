import { traceBitmap, type PathData } from '@savig/engine';
import { selectActiveObjects } from '@savig/editor-state';
import { estimateTextBox, textOutlineKey, type TextMeasureInput, type TextOutlineRegion } from '@savig/interaction';
import { domTextMeasurer } from './measureText';
import { useEditor } from '../store/store';

// Browser text metrics for Break Apart (roadmap 16). Character starts come straight from the SVG
// text layout (getStartPositionOfChar), so split letters land where the Stage drew them. Outlines
// render the same <text> markup the Stage uses into a canvas and trace it: browsers expose no
// glyph outlines for system fonts, and SVG-as-image keeps the layout identical.

const NS = 'http://www.w3.org/2000/svg';
let host: SVGSVGElement | null = null;
let textEl: SVGTextElement | null = null;

function ensureText(): SVGTextElement {
  if (textEl && host?.isConnected) return textEl;
  host = document.createElementNS(NS, 'svg');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden';
  textEl = document.createElementNS(NS, 'text');
  textEl.setAttribute('x', '0');
  textEl.setAttribute('y', '0');
  textEl.setAttribute('dominant-baseline', 'text-before-edge');
  host.appendChild(textEl);
  document.body.appendChild(host);
  return textEl;
}

/** `TextCharMeasurer` for `setTextCharMeasurer`: one start per code point plus the end, or null
 *  when the DOM can't lay text out (jsdom). */
export function domCharStarts(t: TextMeasureInput): number[] | null {
  try {
    const el = ensureText();
    el.setAttribute('font-size', String(t.fontSize));
    if (t.fontFamily) el.setAttribute('font-family', t.fontFamily);
    else el.removeAttribute('font-family');
    el.setAttribute('text-anchor', t.textAnchor ?? 'start');
    el.setAttribute('xml:space', 'preserve');
    el.textContent = t.content;
    const api = el as unknown as {
      getStartPositionOfChar?: (i: number) => { x: number };
      getEndPositionOfChar?: (i: number) => { x: number };
    };
    if (!api.getStartPositionOfChar || !api.getEndPositionOfChar) return null;
    const starts: number[] = [];
    let unit = 0;
    for (const ch of Array.from(t.content)) {
      starts.push(api.getStartPositionOfChar(unit).x);
      unit += ch.length;
    }
    starts.push(api.getEndPositionOfChar(t.content.length - 1).x);
    return starts.every(Number.isFinite) ? starts : null;
  } catch {
    return null;
  }
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function offsetPath(p: PathData, dx: number, dy: number): PathData {
  return { closed: p.closed, nodes: p.nodes.map((n) => ({ ...n, anchor: { x: n.anchor.x + dx, y: n.anchor.y + dy } })) };
}

/** The text's filled outline in its local coordinates, traced from a high-resolution render. */
export async function outlineTextDom(t: TextMeasureInput): Promise<TextOutlineRegion[] | null> {
  try {
    const box = domTextMeasurer(t) ?? estimateTextBox(t.content, t.fontSize, t.textAnchor);
    const pad = t.fontSize * 0.25;
    const k = Math.min(10, Math.max(2, 240 / t.fontSize));
    const vx = box.x - pad;
    const vy = box.y - pad;
    const vw = box.width + pad * 2;
    const vh = box.height + pad * 2;
    const w = Math.ceil(vw * k);
    const h = Math.ceil(vh * k);
    const family = t.fontFamily ? ` font-family="${esc(t.fontFamily)}"` : '';
    const anchor = t.textAnchor ? ` text-anchor="${t.textAnchor}"` : '';
    const svg =
      `<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="${vx} ${vy} ${vw} ${vh}">` +
      `<text x="0" y="0" font-size="${t.fontSize}"${family}${anchor} dominant-baseline="text-before-edge" fill="#000">${esc(t.content)}</text></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const regions = traceBitmap({ width: w, height: h, data: data.data }, { colors: 2, minArea: 4, curveFit: 'normal', corners: 'normal', pixelSize: 1 / k });
    if (regions.length === 0) return null;
    return regions.map((r) => ({ path: offsetPath(r.path, vx, vy), rings: r.rings.map((x) => offsetPath(x, vx, vy)) }));
  } catch {
    return null;
  }
}

/** Break Apart from the command host: outline any one-letter texts in the selection first. */
export async function breakApartWithOutlines(): Promise<void> {
  const s = useEditor.getState();
  const ids = new Set(s.selectedObjectIds.length ? s.selectedObjectIds : s.selectedObjectId ? [s.selectedObjectId] : []);
  const assets = s.history.present.assets;
  const outlines: Record<string, TextOutlineRegion[] | null> = {};
  for (const o of selectActiveObjects(s)) {
    if (!ids.has(o.id)) continue;
    const a = assets.find((x) => x.id === o.assetId);
    if (a?.kind !== 'text' || Array.from(a.content).length !== 1) continue;
    const input: TextMeasureInput = { content: a.content, fontSize: a.fontSize, fontFamily: a.fontFamily, textAnchor: a.textAnchor };
    const key = textOutlineKey(input);
    if (!(key in outlines)) outlines[key] = await outlineTextDom(input);
  }
  useEditor.getState().breakApartSelected(outlines);
}
