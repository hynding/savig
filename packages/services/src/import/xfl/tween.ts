// Classic tweens (roadmap 18 .fla import, 17/18). A keyframe with tweenType="motion" moves its one
// symbol instance to where the next keyframe has it: position (of the transformation point),
// scale, rotation, skew, alpha and colour effect each interpolate, eased by the frame's ease
// (a -100..100 classic ease, one custom cubic, or a curve of several cubics, either for all
// properties or one per property group).
import { flattenPath, tangentAngleDeg, type Easing, type Keyframe, type PathData, type SceneObject, type Transform2D } from '@savig/engine';
import { effectParams, matToTransform, readColor, readColorEffect, readMatrix, type ColorEffect, type ColorStyle, type Mat } from './geometry';
import { child, children, num, type XmlNode } from './xml';

/** How one property group eases: a single easing, or a curve sampled frame by frame. */
type Ease = { easing: Easing } | { curve: (t: number) => number };

const LINEAR: Ease = { easing: 'linear' };

/** The ease of a classic tween for one property group ("position", "rotation", "scale",
 *  "color", "filters"). */
export function tweenEase(frame: XmlNode, target: string): Ease {
  if (frame.attrs.hasCustomEase === 'true') {
    const eases = children(child(frame, 'tweens'), 'CustomEase');
    const single = frame.attrs.useSingleEaseCurve !== 'false';
    const ease = single ? eases.find((e) => (e.attrs.target ?? 'all') === 'all') ?? eases[0] : eases.find((e) => e.attrs.target === target);
    if (ease) return customEase(children(ease, 'Point').map((p) => ({ x: num(p, 'x', 0), y: num(p, 'y', 0) })));
    return LINEAR;
  }
  const e = Math.max(-1, Math.min(1, num(frame, 'acceleration', 0) / 100));
  if (!e) return LINEAR;
  // Animate's classic ease is a quadratic blended with linear: as a cubic its control points are
  // (1/3, (1+e)/3) and (2/3, (2+e)/3), which is exact.
  return { easing: { type: 'cubicBezier', p1: 1 / 3, p2: r4((1 + e) / 3), p3: 2 / 3, p4: r4((2 + e) / 3) } };
}

type P = { x: number; y: number };

/** A custom ease: points p0, then (control, control, point) per cubic segment, x and y in 0..1. */
function customEase(pts: P[]): Ease {
  const segs = Math.floor((pts.length - 1) / 3);
  if (segs < 1) return LINEAR;
  if (segs === 1) {
    const [, c1, c2] = pts;
    return { easing: { type: 'cubicBezier', p1: clamp01(c1.x), p2: r4(c1.y), p3: clamp01(c2.x), p4: r4(c2.y) } };
  }
  return {
    curve: (t) => {
      for (let i = 0; i < segs; i++) {
        const [p0, c1, c2, p1] = pts.slice(i * 3, i * 3 + 4);
        if (t > p1.x && i < segs - 1) continue;
        // Solve x(u) = t by bisection (Animate keeps each segment's x monotonic).
        let lo = 0;
        let hi = 1;
        for (let k = 0; k < 40; k++) {
          const mid = (lo + hi) / 2;
          if (bez(p0.x, c1.x, c2.x, p1.x, mid) < t) lo = mid;
          else hi = mid;
        }
        return bez(p0.y, c1.y, c2.y, p1.y, (lo + hi) / 2);
      }
      return t;
    },
  };
}

const bez = (a: number, b: number, c: number, d: number, u: number) => {
  const v = 1 - u;
  return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d;
};
const clamp01 = (n: number) => Math.max(0, Math.min(1, r4(n)));
const r4 = (n: number) => Math.round(n * 1e4) / 1e4 || 0;

/** Keys for a value going from `a` (at t0) to `b` (at t1), eased. */
function keys(a: number, b: number, t0: number, t1: number, ease: Ease, fps: number, rotationMode?: 'raw'): Keyframe[] {
  const extra = rotationMode ? { rotationMode } : {};
  if ('easing' in ease) {
    return [
      { time: t0, value: a, easing: ease.easing, ...extra },
      { time: t1, value: b, easing: 'linear', ...extra },
    ];
  }
  const frames = Math.max(1, Math.round((t1 - t0) * fps));
  const out: Keyframe[] = [];
  for (let i = 0; i <= frames; i++) {
    out.push({ time: t0 + (t1 - t0) * (i / frames), value: r4(a + (b - a) * ease.curve(i / frames)), easing: 'linear', ...extra });
  }
  return out;
}

/** Make `obj` (built from `startEl`, shown from t0) tween to `endEl` at t1. */
export function applyClassicTween(obj: SceneObject, frame: XmlNode, startEl: XmlNode, endEl: XmlNode, t0: number, t1: number, fps: number): void {
  const from = obj.base;
  const to: Transform2D = matToTransform(readMatrix(endEl), obj.anchorX, obj.anchorY);
  const endColor = readColor(endEl);
  to.opacity = Math.round(endColor.opacity * 1000) / 1000;
  const groups: [keyof Transform2D, string][] = [
    ['x', 'position'], ['y', 'position'], ['scaleX', 'scale'], ['scaleY', 'scale'], ['skewX', 'rotation'], ['opacity', 'color'],
  ];
  for (const [prop, target] of groups) {
    const a = (from[prop] as number | undefined) ?? 0;
    const b = (to[prop] as number | undefined) ?? 0;
    if (Math.abs(a - b) < 1e-6) continue;
    obj.tracks[prop] = keys(a, b, t0, t1, tweenEase(frame, target), fps);
  }
  // Rotation: the shortest way unless the tween asks for turns one way.
  const r0 = from.rotation;
  const r1 = to.rotation;
  const dir = frame.attrs.motionTweenRotate;
  const turns = Math.max(0, Math.round(num(frame, 'motionTweenRotateTimes', 0)));
  let delta = ((((r1 - r0) % 360) + 540) % 360) - 180;
  if (dir === 'clockwise') delta = ((((r1 - r0) % 360) + 360) % 360) + 360 * turns;
  else if (dir === 'counter-clockwise') delta = -((((r0 - r1) % 360) + 360) % 360) - 360 * turns;
  if (Math.abs(delta) > 1e-6) obj.tracks.rotation = keys(r0, r4(r0 + delta), t0, t1, tweenEase(frame, 'rotation'), fps, 'raw');

  tweenColor(obj, frame, readColorEffect(startEl), readColorEffect(endEl), t0, t1, fps);
}

/** Interpolate two colour styles. Within one style (tint to tint, brightness to brightness, or
 *  to / from no effect) Animate moves the style's own values; between styles it moves the
 *  per-channel numbers. */
function mixStyle(a: ColorStyle, b: ColorStyle, k: number): ColorStyle {
  const lerp = (x: number, y: number) => x + (y - x) * k;
  const kinds = new Set([a.kind, b.kind]);
  kinds.delete('none');
  const only = kinds.size === 1 ? [...kinds][0] : undefined;
  if (only === 'brightness') {
    const va = a.kind === 'brightness' ? a.value : 0;
    const vb = b.kind === 'brightness' ? b.value : 0;
    return { kind: 'brightness', value: lerp(va, vb) };
  }
  if (only === 'tint') {
    const ta = a.kind === 'tint' ? a : undefined;
    const tb = b.kind === 'tint' ? b : undefined;
    const rgbA = (ta ?? tb)!.rgb;
    const rgbB = (tb ?? ta)!.rgb;
    return { kind: 'tint', amount: lerp(ta?.amount ?? 0, tb?.amount ?? 0), rgb: [0, 1, 2].map((i) => lerp(rgbA[i], rgbB[i])) as [number, number, number] };
  }
  const ca = channelsOf(a);
  const cb = channelsOf(b);
  return { kind: 'advanced', mul: [0, 1, 2].map((i) => lerp(ca.mul[i], cb.mul[i])) as [number, number, number], off: [0, 1, 2].map((i) => lerp(ca.off[i], cb.off[i])) as [number, number, number] };
}

function channelsOf(st: ColorStyle) {
  const fake: ColorEffect = { style: st, alphaMultiplier: 1, alphaOffset: 0 };
  const p = effectParams(fake) ?? {};
  const ch = ['red', 'green', 'blue'];
  return { mul: ch.map((c) => p[`${c}Multiplier`] ?? 1), off: ch.map((c) => p[`${c}Offset`] ?? 0) };
}

function tweenColor(obj: SceneObject, frame: XmlNode, a: ColorEffect, b: ColorEffect, t0: number, t1: number, fps: number): void {
  if (a.style.kind === 'none' && b.style.kind === 'none' && !a.alphaOffset && !b.alphaOffset) return;
  const ease = tweenEase(frame, 'color');
  const at = (k: number): Record<string, number> => {
    const style = mixStyle(a.style, b.style, k);
    const p = effectParams({ style, alphaMultiplier: 1, alphaOffset: 0 }) ?? {};
    if (a.alphaOffset || b.alphaOffset) {
      // With an alpha offset the alpha travels inside the filter, not in opacity.
      p.alphaMultiplier = a.alphaMultiplier + (b.alphaMultiplier - a.alphaMultiplier) * k;
      p.alphaOffset = a.alphaOffset + (b.alphaOffset - a.alphaOffset) * k;
    }
    return p;
  };
  const filterId = `${obj.id}-color`;
  const start = at(0);
  const existing = obj.filters?.find((f) => f.id === filterId);
  if (existing) existing.params = { ...start };
  else obj.filters = [{ id: filterId, kind: 'colorTransform', params: { ...start } }, ...(obj.filters ?? [])];
  const end = at(1);
  // Within one style (brightness or tint) the style's own value travels, which is not linear in
  // the channel numbers: sample it frame by frame. Otherwise the numbers travel straight.
  const kinds = new Set([a.style.kind, b.style.kind]);
  kinds.delete('none');
  const styleSpace = kinds.size === 1 && !kinds.has('advanced');
  const frames = Math.max(1, Math.round((t1 - t0) * fps));
  const def = (p: string) => (p.endsWith('Multiplier') ? 1 : 0);
  const sampled = styleSpace
    ? Array.from({ length: frames + 1 }, (_, i) => {
        const u = i / frames;
        return { time: t0 + (t1 - t0) * u, p: at('easing' in ease ? easeValue(ease.easing, u) : ease.curve(u)) };
      })
    : [];
  for (const p of new Set([...Object.keys(start), ...Object.keys(end), ...sampled.flatMap((x) => Object.keys(x.p))])) {
    const va = start[p] ?? def(p);
    const vb = end[p] ?? def(p);
    let track: Keyframe[];
    if (styleSpace) {
      const vals = sampled.map((x) => x.p[p] ?? def(p));
      if (vals.every((v) => Math.abs(v - va) < 1e-6)) continue;
      track = sampled.map((x, i) => ({ time: x.time, value: r4(vals[i]), easing: 'linear' as const }));
    } else {
      if (Math.abs(va - vb) < 1e-6) continue;
      track = keys(va, vb, t0, t1, ease, fps);
    }
    obj.filterTracks = { ...obj.filterTracks, [`${filterId}.${p}`]: track };
  }
}

/** A cubic-bezier or named ease at u (for sampling). */
function easeValue(e: Easing, u: number): number {
  if (e === 'linear' || typeof e === 'string') return u;
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (bez(0, e.p1, e.p3, 1, mid) < u) lo = mid;
    else hi = mid;
  }
  return bez(0, e.p2, e.p4, 1, (lo + hi) / 2);
}

/** Tween a group (its members sit in timeline space): the group moves by the change `delta`
 *  between the start and end keyframes, about its centre. */
export function applyGroupTween(obj: SceneObject, frame: XmlNode, delta: Mat, center: { x: number; y: number }, t0: number, t1: number, fps: number): void {
  obj.anchorX = center.x;
  obj.anchorY = center.y;
  const to = matToTransform(delta, center.x, center.y);
  for (const prop of ['x', 'y', 'scaleX', 'scaleY', 'skewX'] as const) {
    const a = prop === 'scaleX' || prop === 'scaleY' ? 1 : 0;
    const b = (to[prop] as number | undefined) ?? a;
    if (Math.abs(a - b) < 1e-6) continue;
    obj.tracks[prop] = keys(a, b, t0, t1, tweenEase(frame, prop === 'x' || prop === 'y' ? 'position' : 'scale'), fps);
  }
  if (Math.abs(to.rotation) > 1e-6) obj.tracks.rotation = keys(0, to.rotation, t0, t1, tweenEase(frame, 'rotation'), fps, 'raw');
}

/** Make a tweened instance follow a motion guide: its transformation point moves along `guide`
 *  (timeline space) from the point nearest where it starts to the point nearest where it ends,
 *  eased like its position; with orient-to-path it also turns with the path. */
export function applyMotionGuide(obj: SceneObject, frame: XmlNode, guide: PathData, t0: number, t1: number, fps: number): void {
  const flat = flattenPath(guide);
  if (!(flat.total > 1e-6)) return;
  const endOf = (prop: 'x' | 'y') => {
    const tr = obj.tracks[prop];
    return tr && tr.length ? tr[tr.length - 1].value : obj.base[prop];
  };
  const nearest = (x: number, y: number) => {
    let best = 0;
    let bestD = Infinity;
    flat.pts.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return flat.cum[best] / flat.total;
  };
  const f0 = nearest(obj.base.x + obj.anchorX, obj.base.y + obj.anchorY);
  const f1 = nearest(endOf('x') + obj.anchorX, endOf('y') + obj.anchorY);
  // Savig puts the object's x/y on the path, so the path is shifted by the anchor.
  const path: PathData = { closed: false, nodes: guide.nodes.map((n) => ({ ...n, anchor: { x: r4(n.anchor.x - obj.anchorX), y: r4(n.anchor.y - obj.anchorY) } })) };
  const orient = frame.attrs.motionTweenOrientToPath === 'true';
  delete obj.tracks.x;
  delete obj.tracks.y;
  obj.motionPath = { path, orient, progress: keys(r4(f0), r4(f1), t0, t1, tweenEase(frame, 'position'), fps) };
  if (orient) {
    // Keep the angle the object starts at relative to the path.
    obj.base.rotation = r4(obj.base.rotation - tangentAngleDeg(path, f0));
    delete obj.tracks.rotation;
  }
}
