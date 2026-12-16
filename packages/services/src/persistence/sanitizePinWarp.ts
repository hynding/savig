// Asset Warp (roadmap 18, spec 2026-12-16-asset-warp-design): load-time check of `pinWarp`. Pins
// need a unique string id and finite rest/at points; a keyed axis keeps only finite keys (sorted,
// easing a string or object). At most MAX_WARP_PINS. Malformed or empty -> the warp is dropped.
import { MAX_WARP_PINS, type Keyframe, type Project, type SceneObject, type WarpPin } from '@savig/engine';
import { sanitizeAllObjects } from './sanitizeMasks';

const pt = (v: unknown): { x: number; y: number } | null => {
  const o = v as { x?: unknown; y?: unknown } | null;
  return o && typeof o === 'object' && typeof o.x === 'number' && Number.isFinite(o.x) && typeof o.y === 'number' && Number.isFinite(o.y) ? { x: o.x, y: o.y } : null;
};

function track(v: unknown): Keyframe[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const keys = v
    .filter((k): k is Keyframe => !!k && typeof k === 'object' && Number.isFinite((k as Keyframe).time) && Number.isFinite((k as Keyframe).value) && (typeof (k as Keyframe).easing === 'string' || (!!(k as Keyframe).easing && typeof (k as Keyframe).easing === 'object')))
    .map((k) => ({ time: k.time, value: k.value, easing: k.easing }))
    .sort((a, b) => a.time - b.time);
  return keys.length ? keys : undefined;
}

function sanitizeObjectWarp(o: SceneObject): SceneObject {
  if (!('pinWarp' in o)) return o;
  const raw = (o as { pinWarp?: unknown }).pinWarp as { pins?: unknown } | undefined;
  const pins: WarpPin[] = [];
  const ids = new Set<string>();
  for (const p of Array.isArray(raw?.pins) ? raw!.pins : []) {
    const r = p as Record<string, unknown>;
    const rest = pt(r?.rest);
    const at = pt(r?.at);
    if (typeof r?.id !== 'string' || !r.id || ids.has(r.id) || !rest || !at) continue;
    ids.add(r.id);
    const pin: WarpPin = { id: r.id, rest, at };
    const xs = track(r.xTrack);
    const ys = track(r.yTrack);
    if (xs) pin.xTrack = xs;
    if (ys) pin.yTrack = ys;
    pins.push(pin);
    if (pins.length >= MAX_WARP_PINS) break;
  }
  if (pins.length && JSON.stringify({ pins }) === JSON.stringify(raw)) return o;
  const out = { ...o };
  if (pins.length) out.pinWarp = { pins };
  else delete out.pinWarp;
  return out;
}

export function sanitizePinWarp(project: Project): Project {
  return sanitizeAllObjects(project, sanitizeObjectWarp);
}
