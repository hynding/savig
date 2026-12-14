// Lottie import (roadmap 16, spec 2026-12-14-lottie-import): reading Lottie animated properties
// into Savig keyframe tracks.
//
// A Lottie property is `{ a: 0|1, k }`. Static: `k` is the value (a number or an array). Animated:
// `k` is a list of keyframes `{ t, s, e?, i, o, h?, to?, ti? }` where `t` is a frame, `s` the value
// from that key (wrapped in an array for scalars), `o`/`i` the out/in tangents of the ease into the
// NEXT key (one bezier, the same as CSS cubic-bezier(o.x, o.y, i.x, i.y)), `h: 1` a hold, and
// `to`/`ti` spatial tangents of a position path. Files older than bodymovin 5.5 carry the segment's
// end value as `e` and leave `s` off the last key; both forms read the same.
//
// Everything here is defensive: the JSON is untrusted, so every number is checked finite and every
// list is capped (see LIMITS) before it reaches the model.
import type { CubicBezierEasing, Easing, Keyframe } from '@savig/engine';

export const LIMITS = {
  /** Keyframes read per property. */
  keys: 10_000,
  /** Nodes read per path. */
  nodes: 20_000,
  /** Objects the whole import may create. */
  objects: 20_000,
  /** Nesting depth of shape groups and precomps. */
  depth: 64,
  /** Frames sampled per channel when keys must be resampled. */
  samples: 20_000,
} as const;

/** A hold is emulated by a second key this many seconds before the next key. */
export const HOLD_EPSILON = 1e-4;

export interface ImportContext {
  /** Frame rate of the root composition. */
  fr: number;
  /** Frame -> seconds for the layer being read (folds in the composition's ip, a layer's st/sr). */
  toSeconds: (frame: number) => number;
  warn: (message: string) => void;
}

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function numArray(v: unknown, max = 64): number[] {
  if (typeof v === 'number') return Number.isFinite(v) ? [v] : [];
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (let i = 0; i < v.length && i < max; i++) out.push(num(v[i]));
  return out;
}

/** One read keyframe: its time in seconds, its value (one entry per dimension), the ease into the
 *  next key per dimension, and spatial tangents (position only). */
export interface RawKey<V> {
  time: number;
  value: V;
  /** Absent on the last key. `hold` = no tween to the next key. */
  ease?: Easing[] | 'hold';
  to?: number[];
  ti?: number[];
}

export type Animated<V> = { static: V } | { keys: RawKey<V>[] };

function bezierComponent(v: unknown, dim: number): number {
  if (Array.isArray(v)) return num(v[Math.min(dim, v.length - 1)], 0);
  return num(v, 0);
}

/** The ease from one Lottie key into the next, for dimension `dim`. */
function easeFor(k: Record<string, unknown>, dim: number): Easing {
  const o = isObj(k.o) ? k.o : undefined;
  const i = isObj(k.i) ? k.i : undefined;
  if (!o || !i) return 'linear';
  const ox = clamp01(bezierComponent(o.x, dim));
  const oy = bezierComponent(o.y, dim);
  const ix = clamp01(bezierComponent(i.x, dim));
  const iy = bezierComponent(i.y, dim);
  // A bezier whose handles sit on the diagonal is a straight line.
  if (Math.abs(ox - oy) < 1e-9 && Math.abs(ix - iy) < 1e-9) return 'linear';
  const e: CubicBezierEasing = { type: 'cubicBezier', p1: ox, p2: oy, p3: ix, p4: iy };
  return e;
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function isKeyList(k: unknown): k is unknown[] {
  return Array.isArray(k) && k.length > 0 && isObj(k[0]) && 't' in k[0];
}

/** Read an animated property whose values go through `readValue`. `dims` is how many ease
 *  dimensions to read (a position has 2; a color or a path has 1 shared ease). */
export function readAnimated<V>(
  raw: unknown,
  ctx: ImportContext,
  readValue: (v: unknown) => V | undefined,
  fallback: V,
  dims = 1,
): Animated<V> {
  if (!isObj(raw)) return { static: fallback };
  const k = raw.k;
  if (!isKeyList(k)) {
    const v = readValue(k);
    return { static: v === undefined ? fallback : v };
  }
  const list = k.slice(0, LIMITS.keys);
  if (k.length > LIMITS.keys) ctx.warn(`A property had more than ${LIMITS.keys} keyframes; the rest were dropped.`);
  const keys: RawKey<V>[] = [];
  let prevEnd: unknown;
  for (let n = 0; n < list.length; n++) {
    const key = list[n];
    if (!isObj(key)) continue;
    const sRaw = 's' in key ? key.s : prevEnd;
    prevEnd = key.e;
    const value = readValue(unwrapScalar(sRaw));
    if (value === undefined) continue;
    const time = ctx.toSeconds(num(key.t));
    if (keys.length > 0 && time < keys[keys.length - 1].time) continue; // keys must ascend
    const rk: RawKey<V> = { time, value };
    if (n < list.length - 1) {
      if (key.h === 1 || key.h === true) rk.ease = 'hold';
      else rk.ease = Array.from({ length: Math.max(1, dims) }, (_, d) => easeFor(key, d));
      const to = numArray(key.to, 3);
      const ti = numArray(key.ti, 3);
      if (to.length >= 2) rk.to = to;
      if (ti.length >= 2) rk.ti = ti;
    }
    keys.push(rk);
  }
  if (keys.length === 0) return { static: fallback };
  if (keys.length === 1) return { static: keys[0].value };
  return { keys };
}

/** Lottie wraps scalar key values in a one-element array (`s: [50]`) and path key values in a
 *  one-element array of shapes (`s: [{ v, i, o, c }]`). */
function unwrapScalar(v: unknown): unknown {
  if (Array.isArray(v) && v.length === 1 && (isObj(v[0]) || typeof v[0] === 'number')) return v[0];
  return v;
}

/** A number-vector property (position, scale, anchor, a color). */
export function readVector(raw: unknown, ctx: ImportContext, fallback: number[], dims = fallback.length): Animated<number[]> {
  return readAnimated(
    raw,
    ctx,
    (v) => {
      const a = numArray(v, 64);
      if (a.length === 0) return undefined;
      return Array.from({ length: fallback.length }, (_, i) => (i < a.length ? a[i] : fallback[i]));
    },
    fallback,
    dims,
  );
}

/** A scalar property (rotation, opacity, a radius). */
export function readScalar(raw: unknown, ctx: ImportContext, fallback: number): Animated<number> {
  return readAnimated(
    raw,
    ctx,
    (v) => {
      if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
      const a = numArray(v, 4);
      return a.length > 0 ? a[0] : undefined;
    },
    fallback,
    1,
  );
}

export function isStatic<V>(a: Animated<V>): a is { static: V } {
  return 'static' in a;
}

/** The value at the first key (or the static value). */
export function firstValue<V>(a: Animated<V>): V {
  return isStatic(a) ? a.static : a.keys[0].value;
}

/** A scalar channel as Savig keyframes: `map` turns the read value into the model value. Holds
 *  become a second key HOLD_EPSILON before the next one. Returns a static number when the
 *  property does not animate. */
export function toTrack<V>(
  a: Animated<V>,
  map: (v: V) => number,
  dim = 0,
  extra?: Partial<Keyframe>,
): number | Keyframe[] {
  if (isStatic(a)) return map(a.static);
  const out: Keyframe[] = [];
  const keys = a.keys;
  for (let n = 0; n < keys.length; n++) {
    const k = keys[n];
    const value = map(k.value);
    const ease = k.ease;
    if (ease === 'hold' && n < keys.length - 1) {
      out.push({ time: k.time, value, easing: 'linear', ...extra });
      const holdEnd = keys[n + 1].time - HOLD_EPSILON;
      if (holdEnd > k.time) out.push({ time: holdEnd, value, easing: 'linear', ...extra });
      continue;
    }
    const easing = ease && ease !== 'hold' ? ease[Math.min(dim, ease.length - 1)] : 'linear';
    out.push({ time: k.time, value, easing, ...extra });
  }
  return dedupeTimes(out);
}

/** Two keys at the same time (a hold right before a key, or a file with duplicate frames) would
 *  make a zero-length segment; keep the later one. */
function dedupeTimes(keys: Keyframe[]): Keyframe[] {
  const out: Keyframe[] = [];
  for (const k of keys) {
    if (out.length > 0 && Math.abs(out[out.length - 1].time - k.time) < 1e-9) out[out.length - 1] = k;
    else out.push(k);
  }
  return out;
}

/** A scalar channel, static or keyed. */
export type Channel = number | Keyframe[];

export function channelAt(c: Channel, t: number, interp: (track: Keyframe[], t: number) => number): number {
  return typeof c === 'number' ? c : interp(c, t);
}

/** Combine two channels value-wise. When at most one animates, its keys (and eases) carry over;
 *  when both animate on the same key times the first's eases carry over; otherwise the result is
 *  resampled every frame (linear between frames). */
export function combine(
  a: Channel,
  b: Channel,
  f: (x: number, y: number) => number,
  interp: (track: Keyframe[], t: number) => number,
  fps: number,
): Channel {
  if (typeof a === 'number' && typeof b === 'number') return f(a, b);
  if (typeof b === 'number') return (a as Keyframe[]).map((k) => ({ ...k, value: f(k.value, b) }));
  if (typeof a === 'number') return b.map((k) => ({ ...k, value: f(a, k.value) }));
  const sameTimes = a.length === b.length && a.every((k, i) => Math.abs(k.time - b[i].time) < 1e-9);
  if (sameTimes) return a.map((k, i) => ({ ...k, value: f(k.value, b[i].value) }));
  return resample([a, b], (t) => f(interp(a, t), interp(b, t)), fps);
}

/** Sample `value(t)` on every frame between the earliest and latest key of `tracks` (and at every
 *  key time), as linear keys. */
export function resample(tracks: Keyframe[][], value: (t: number) => number, fps: number): Keyframe[] {
  const times = new Set<number>();
  let lo = Infinity;
  let hi = -Infinity;
  for (const tr of tracks) {
    for (const k of tr) {
      times.add(k.time);
      lo = Math.min(lo, k.time);
      hi = Math.max(hi, k.time);
    }
  }
  if (!Number.isFinite(lo)) return [];
  const step = 1 / Math.max(1, fps);
  for (let t = lo, n = 0; t < hi && n < LIMITS.samples; t += step, n++) times.add(Math.round(t * 1e6) / 1e6);
  return [...times]
    .sort((x, y) => x - y)
    .map((t) => ({ time: t, value: value(t), easing: 'linear' as const }));
}

/** Lottie colors are 0..1 RGB(A) (very old files used 0..255). */
export function colorToHex(c: number[]): string {
  const big = c.slice(0, 3).some((v) => v > 1);
  const to255 = (v: number) => Math.round(Math.min(255, Math.max(0, big ? v : v * 255)));
  return '#' + [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0].map((v) => to255(v).toString(16).padStart(2, '0')).join('');
}
