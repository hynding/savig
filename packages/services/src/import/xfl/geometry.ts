// Animate matrices, colour effects and fill styles mapped to Savig (roadmap 18 .fla import).
import type { Gradient, GradientStop, Transform2D } from '@savig/engine';
import { child, children, num, type XmlNode } from './xml';

/** An affine matrix as Animate writes it: x' = a·x + c·y + tx, y' = b·x + d·y + ty (pixels). */
export interface Mat {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export const IDENTITY: Mat = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/** The <matrix><Matrix …/></matrix> under `node`, or identity. */
export function readMatrix(node: XmlNode | undefined): Mat {
  const m = child(child(node, 'matrix'), 'Matrix');
  if (!m) return IDENTITY;
  return { a: num(m, 'a', 1), b: num(m, 'b', 0), c: num(m, 'c', 0), d: num(m, 'd', 1), tx: num(m, 'tx', 0), ty: num(m, 'ty', 0) };
}

export const mul = (p: Mat, q: Mat): Mat => ({
  a: p.a * q.a + p.c * q.b,
  b: p.b * q.a + p.d * q.b,
  c: p.a * q.c + p.c * q.d,
  d: p.b * q.c + p.d * q.d,
  tx: p.a * q.tx + p.c * q.ty + p.tx,
  ty: p.b * q.tx + p.d * q.ty + p.ty,
});

export const apply = (m: Mat, x: number, y: number) => ({ x: m.a * x + m.c * y + m.tx, y: m.b * x + m.d * y + m.ty });

const r4 = (n: number) => (Math.abs(n) < 1e-9 ? 0 : Math.round(n * 1e4) / 1e4);

/** Savig's transform for matrix `m` about the local pivot (anchor). Savig composes
 *  translate(x,y)·translate(anchor)·rotate·skewX·scale·translate(-anchor), so the linear part
 *  splits exactly into rotation, a horizontal skew and scale. */
export function matToTransform(m: Mat, anchorX: number, anchorY: number): Transform2D {
  const scaleX = Math.hypot(m.a, m.b);
  const theta = scaleX > 1e-12 ? Math.atan2(m.b, m.a) : 0;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const scaleY = -sin * m.c + cos * m.d;
  const shear = cos * m.c + sin * m.d; // = tan(skew)·scaleY
  const skew = Math.abs(scaleY) > 1e-12 ? Math.atan(shear / scaleY) : 0;
  const lx = m.a * anchorX + m.c * anchorY;
  const ly = m.b * anchorX + m.d * anchorY;
  const t: Transform2D = {
    x: r4(m.tx + lx - anchorX),
    y: r4(m.ty + ly - anchorY),
    scaleX: r4(scaleX),
    scaleY: r4(scaleY),
    rotation: r4((theta * 180) / Math.PI),
    opacity: 1,
  };
  const skewDeg = r4((skew * 180) / Math.PI);
  if (skewDeg) t.skewX = skewDeg;
  return t;
}

/** An instance's colour effect in Animate's own terms (what a tween interpolates). */
export type ColorStyle =
  | { kind: 'none' }
  | { kind: 'tint'; amount: number; rgb: [number, number, number] }
  | { kind: 'brightness'; value: number }
  | { kind: 'advanced'; mul: [number, number, number]; off: [number, number, number] };

export interface ColorEffect {
  style: ColorStyle;
  alphaMultiplier: number;
  alphaOffset: number;
}

export function readColorEffect(node: XmlNode | undefined): ColorEffect {
  const col = child(child(node, 'color'), 'Color');
  const out: ColorEffect = { style: { kind: 'none' }, alphaMultiplier: num(col, 'alphaMultiplier', 1), alphaOffset: num(col, 'alphaOffset', 0) };
  if (!col) return out;
  const tint = num(col, 'tintMultiplier', 0);
  const brightness = num(col, 'brightness', 0);
  if (tint !== 0 && col.attrs.tintColor) {
    const c = hex(col.attrs.tintColor);
    out.style = { kind: 'tint', amount: tint, rgb: [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number] };
  } else if (brightness !== 0) {
    out.style = { kind: 'brightness', value: Math.max(-1, Math.min(1, brightness)) };
  } else {
    const ch = ['red', 'green', 'blue'];
    const mul = ch.map((c) => num(col, `${c}Multiplier`, 1)) as [number, number, number];
    const off = ch.map((c) => num(col, `${c}Offset`, 0)) as [number, number, number];
    if (mul.some((v) => v !== 1) || off.some((v) => v !== 0)) out.style = { kind: 'advanced', mul, off };
  }
  return out;
}

/** The style as per-channel multipliers and offsets. */
export function styleChannels(st: ColorStyle): { mul: [number, number, number]; off: [number, number, number] } {
  if (st.kind === 'tint') return { mul: [1 - st.amount, 1 - st.amount, 1 - st.amount], off: st.rgb.map((c) => st.amount * c) as [number, number, number] };
  if (st.kind === 'brightness') {
    const b = st.value;
    return { mul: [1 - Math.abs(b), 1 - Math.abs(b), 1 - Math.abs(b)], off: b > 0 ? [255 * b, 255 * b, 255 * b] : [0, 0, 0] };
  }
  if (st.kind === 'advanced') return { mul: st.mul, off: st.off };
  return { mul: [1, 1, 1], off: [0, 0, 0] };
}

/** colorTransform filter params for an effect (default entries left out), or undefined. Alpha
 *  goes to opacity unless there is an alpha offset. */
export function effectParams(e: ColorEffect): Record<string, number> | undefined {
  const t: Record<string, number> = {};
  const set = (k: string, v: number, def: number) => {
    const r = Math.round(v * 1e4) / 1e4 || 0;
    if (Number.isFinite(r) && r !== def) t[k] = r;
  };
  const { mul, off } = styleChannels(e.style);
  ['red', 'green', 'blue'].forEach((ch, i) => {
    set(`${ch}Multiplier`, mul[i], 1);
    set(`${ch}Offset`, off[i], 0);
  });
  if (e.alphaOffset !== 0) {
    set('alphaMultiplier', e.alphaMultiplier, 1);
    set('alphaOffset', e.alphaOffset, 0);
  }
  return Object.keys(t).length ? t : undefined;
}

/** An instance's colour effect: opacity, plus colorTransform params when it has colour. */
export function readColor(node: XmlNode | undefined): { opacity: number; transform?: Record<string, number> } {
  const e = readColorEffect(node);
  const transform = effectParams(e);
  const opacity = e.alphaOffset !== 0 ? 1 : Math.max(0, Math.min(1, e.alphaMultiplier));
  return transform ? { opacity, transform } : { opacity };
}

export function hex(c: string | undefined, fallback = '#000000'): string {
  if (!c) return fallback;
  const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(c.trim());
  return m ? `#${m[1].toLowerCase()}` : fallback;
}

/** A fill: solid colour (with alpha) or a gradient in shape space. */
export type FillSpec =
  | { kind: 'solid'; color: string; alpha: number }
  | { kind: 'gradient'; type: 'linear' | 'radial'; stops: GradientStop[]; matrix: Mat; focal: number; spread?: 'reflect' | 'repeat' }
  | { kind: 'bitmap'; bitmapPath: string; matrix: Mat; clipped?: boolean }
  | { kind: 'none' };

/** Read the paint inside a FillStyle / a stroke's <fill>. */
export function readFill(node: XmlNode | undefined): FillSpec {
  const solid = child(node, 'SolidColor');
  if (solid) return { kind: 'solid', color: hex(solid.attrs.color), alpha: Math.max(0, Math.min(1, num(solid, 'alpha', 1))) };
  for (const tag of ['LinearGradient', 'RadialGradient'] as const) {
    const g = child(node, tag);
    if (!g) continue;
    const stops = children(g, 'GradientEntry').map((e) => {
      const alpha = num(e, 'alpha', 1);
      return { offset: Math.max(0, Math.min(1, num(e, 'ratio', 0))), color: hex(e.attrs.color), ...(alpha < 1 ? { opacity: alpha } : {}) };
    });
    if (stops.length === 0) return { kind: 'none' };
    const spread = g.attrs.spreadMethod;
    return {
      kind: 'gradient',
      type: tag === 'LinearGradient' ? 'linear' : 'radial',
      stops,
      matrix: readMatrix(g),
      focal: num(g, 'focalPointRatio', 0),
      ...(spread === 'reflect' || spread === 'repeat' ? { spread } : {}),
    };
  }
  const bmp = child(node, 'BitmapFill');
  if (bmp) return { kind: 'bitmap', bitmapPath: bmp.attrs.bitmapPath ?? '', matrix: readMatrix(bmp), ...(bmp.attrs.bitmapIsClipped === 'true' ? { clipped: true } : {}) };
  return { kind: 'none' };
}

/** Animate's gradient square is ±819.2 px (±16384 twips) before its matrix. */
const G = 819.2;

/** A gradient in the objectBoundingBox units Savig paints with, for a shape whose box is `box`.
 *  A radial gradient's circle follows the box's width (non-uniform boxes stretch it). */
export function gradientForBox(f: Extract<FillSpec, { kind: 'gradient' }>, box: { minX: number; minY: number; maxX: number; maxY: number }): Gradient {
  const w = Math.max(1e-6, box.maxX - box.minX);
  const h = Math.max(1e-6, box.maxY - box.minY);
  const u = (p: { x: number; y: number }) => ({ x: r4((p.x - box.minX) / w), y: r4((p.y - box.minY) / h) });
  if (f.type === 'linear') {
    const p1 = u(apply(f.matrix, -G, 0));
    const p2 = u(apply(f.matrix, G, 0));
    return { type: 'linear', x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, stops: f.stops };
  }
  const c = apply(f.matrix, 0, 0);
  const edge = apply(f.matrix, G, 0);
  const radius = Math.hypot(edge.x - c.x, edge.y - c.y);
  const cu = u(c);
  const g: Gradient = { type: 'radial', cx: cu.x, cy: cu.y, r: r4(radius / w), stops: f.stops };
  if (f.focal) {
    const fp = u(apply(f.matrix, f.focal * G, 0));
    g.fx = fp.x;
    g.fy = fp.y;
  }
  return g;
}
