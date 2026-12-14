// Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers). A driver computes a numeric
// property from a data-table column or an audio clip's loudness and BAKES the values into the
// property's keyframe track. Because the result is ordinary keys, the Stage, the runtime, every
// export (SMIL, CSS, Lottie, HTML, PNG, GIF, video) and older builds of the same format major
// play it unchanged; the driver itself is only the recipe, re-run whenever its inputs change.

import { EXTRA_MODIFIABLE_PROPERTIES, MODIFIABLE_PROPERTIES } from './modifiers';
import { interpolate } from './interpolate';
import type {
  AnimatableProperty, Asset, AudioDriverSource, DataAsset, DataDriverSource, DriverSource, EasingName, Keyframe, Project, PropertyDriver, SceneObject,
} from './types';

/** Properties a driver may drive: every numeric `tracks` property. */
export const DRIVABLE_PROPERTIES: readonly AnimatableProperty[] = [...MODIFIABLE_PROPERTIES, ...EXTRA_MODIFIABLE_PROPERTIES];

export const isDrivableProperty = (p: unknown): p is AnimatableProperty =>
  typeof p === 'string' && (DRIVABLE_PROPERTIES as readonly string[]).includes(p);

/** Most keys one bake writes (10 minutes at 30 fps fits). */
export const MAX_DRIVER_KEYS = 20000;
/** Data-table limits (shared with the importer and the load-time sanitizer). */
export const DATA_LIMITS = { rows: 10000, columns: 256, cell: 1000 } as const;

/** A table cell as a number, or null when it isn't one. Numeric strings count ("12.5", "-3e2"). */
export function cellNumber(cell: unknown): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  if (typeof cell !== 'string') return null;
  const t = cell.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** The (time, value) points a data source reads from its table: rows whose cell is not a number
 *  are skipped; with a time column, rows are ordered by time and a repeated time keeps the last. */
export function dataSourcePoints(table: DataAsset, src: DataDriverSource, fps: number): { time: number; value: number }[] | null {
  const col = table.columns.indexOf(src.column);
  if (col < 0) return null;
  const tcol = src.timeColumn !== undefined ? table.columns.indexOf(src.timeColumn) : -1;
  if (src.timeColumn !== undefined && tcol < 0) return null;
  const every = src.every !== undefined && src.every > 0 ? src.every : 1 / fps;
  const start = src.start ?? 0;
  const pts: { time: number; value: number }[] = [];
  table.rows.forEach((row, i) => {
    const v = cellNumber(row[col]);
    if (v === null) return;
    const t = tcol >= 0 ? cellNumber(row[tcol]) : start + i * every;
    if (t === null || t < 0) return;
    pts.push({ time: t, value: v });
  });
  if (tcol >= 0) {
    pts.sort((a, b) => a.time - b.time);
    for (let i = pts.length - 1; i > 0; i--) if (pts[i - 1].time === pts[i].time) pts.splice(i - 1, 1);
  }
  return pts;
}

/** The source as keys before scale / offset: data rows (with their easing) or audio levels. */
function sourceKeys(driver: PropertyDriver, assets: readonly Asset[], fps: number): Keyframe[] | null {
  const src = driver.source;
  if (src.kind === 'data') {
    const table = assets.find((a): a is DataAsset => a.id === src.assetId && a.kind === 'data');
    if (!table) return null;
    const pts = dataSourcePoints(table, src, fps);
    if (!pts) return null;
    const easing: EasingName = src.easing ?? 'linear';
    return pts.map((p) => ({ time: p.time, value: p.value, easing }));
  }
  if (!(src.fps > 0)) return null;
  return src.levels.map((v, i) => ({ time: src.start + i / src.fps, value: Number.isFinite(v) ? v : 0, easing: 'linear' }));
}

/** Drop keys a linear segment through their neighbours already passes through. */
function simplify(keys: Keyframe[]): Keyframe[] {
  if (keys.length < 3) return keys;
  let min = Infinity;
  let max = -Infinity;
  for (const k of keys) {
    if (k.value < min) min = k.value;
    if (k.value > max) max = k.value;
  }
  const eps = (max - min) * 1e-6 + 1e-9;
  const out: Keyframe[] = [keys[0]];
  for (let i = 1; i < keys.length - 1; i++) {
    const a = out[out.length - 1];
    const b = keys[i];
    const c = keys[i + 1];
    const f = (b.time - a.time) / (c.time - a.time);
    if (a.easing === 'linear' && b.easing === 'linear' && Math.abs(a.value + (c.value - a.value) * f - b.value) <= eps) continue;
    out.push(b);
  }
  out.push(keys[keys.length - 1]);
  return out;
}

/** The property's own value when it has no keys (for 'add' on an unkeyed property). */
export function staticPropertyValue(obj: SceneObject, prop: AnimatableProperty): number {
  const fromBase = (obj.base as unknown as Record<string, number | undefined>)[prop];
  if (fromBase !== undefined) return fromBase;
  const fromShape = (obj.shapeBase as Record<string, number | undefined> | undefined)?.[prop];
  return fromShape ?? 0;
}

/** The keys a driver bakes for `prop` of `obj`, or null when its source is missing (a deleted
 *  table or column): the track is then left as it is. */
export function bakeDriverKeys(
  obj: SceneObject,
  prop: AnimatableProperty,
  driver: PropertyDriver,
  assets: readonly Asset[],
  fps: number,
): Keyframe[] | null {
  const src = sourceKeys(driver, assets, fps);
  if (!src) return null;
  const scale = driver.scale ?? 1;
  const offset = driver.offset ?? 0;
  const add = driver.mode === 'add';
  const smoothing = driver.smoothing && driver.smoothing > 0 ? driver.smoothing : 0;
  const rotation = prop === 'rotation';
  const finish = (keys: Keyframe[]): Keyframe[] => {
    const finite = keys.filter((k) => Number.isFinite(k.value) && Number.isFinite(k.time));
    return rotation ? finite.map((k) => ({ ...k, rotationMode: 'raw' as const })) : finite;
  };
  if (src.length === 0) return [];

  // Plain data rows: one key per row, eased as asked.
  if (!add && !smoothing && driver.source.kind === 'data') {
    return finish(src.slice(0, MAX_DRIVER_KEYS).map((k) => ({ ...k, value: offset + scale * k.value })));
  }

  // Otherwise sample once per frame (fewer when that would pass the key cap).
  const under = driver.under && driver.under.length > 0 ? driver.under : null;
  const own = (t: number) => (under ? interpolate(under, t, rotation) : staticPropertyValue(obj, prop));
  let t0 = src[0].time;
  let t1 = src[src.length - 1].time;
  if (add && under) {
    t0 = Math.min(t0, under[0].time);
    t1 = Math.max(t1, under[under.length - 1].time);
  }
  const rate = fps > 0 ? fps : 30;
  let n = Math.floor((t1 - t0) * rate + 1e-9) + 1;
  const step = n > MAX_DRIVER_KEYS ? (t1 - t0) / (MAX_DRIVER_KEYS - 1) : 1 / rate;
  n = Math.min(n, MAX_DRIVER_KEYS);
  const times: number[] = [];
  for (let i = 0; i < n; i++) times.push(t0 + i * step);
  if (times[times.length - 1] < t1 - 1e-9 && times.length < MAX_DRIVER_KEYS) times.push(t1);
  let values = times.map((t) => interpolate(src, t));
  if (smoothing) {
    const half = Math.max(0, Math.floor(smoothing / step / 2 + 1e-6));
    if (half > 0) {
      const prefix = [0];
      for (const v of values) prefix.push(prefix[prefix.length - 1] + v);
      values = values.map((_, i) => {
        const lo = Math.max(0, i - half);
        const hi = Math.min(values.length - 1, i + half);
        return (prefix[hi + 1] - prefix[lo]) / (hi - lo + 1);
      });
    }
  }
  const keys = times.map((t, i) => ({ time: t, value: offset + scale * values[i] + (add ? own(t) : 0), easing: 'linear' as const }));
  return finish(simplify(keys));
}

function sameKeys(a: readonly Keyframe[] | undefined, b: readonly Keyframe[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.time !== y.time || x.value !== y.value || x.rotationMode !== y.rotationMode) return false;
    if (x.easing !== y.easing && JSON.stringify(x.easing) !== JSON.stringify(y.easing)) return false;
  }
  return true;
}

/** `obj` with every driven track re-baked (the same object when nothing changes). */
export function bakeObjectDrivers(obj: SceneObject, assets: readonly Asset[], fps: number): SceneObject {
  if (!obj.drivers) return obj;
  let tracks = obj.tracks;
  for (const [prop, driver] of Object.entries(obj.drivers) as [AnimatableProperty, PropertyDriver | undefined][]) {
    if (!driver) continue;
    const keys = bakeDriverKeys(obj, prop, driver, assets, fps);
    if (keys === null || sameKeys(tracks[prop], keys)) continue;
    if (tracks === obj.tracks) tracks = { ...obj.tracks };
    if (keys.length > 0) tracks[prop] = keys;
    else delete tracks[prop];
  }
  return tracks === obj.tracks ? obj : { ...obj, tracks };
}

/** Every driven object of a list re-baked (the same array when nothing changes). */
export function bakeDriversIn(objects: SceneObject[], assets: readonly Asset[], fps: number): SceneObject[] {
  let out: SceneObject[] | null = null;
  objects.forEach((o, i) => {
    const b = bakeObjectDrivers(o, assets, fps);
    if (b !== o) (out ??= objects.slice())[i] = b;
  });
  return out ?? objects;
}

/** Every driver in the project (root, scenes, symbols) re-baked; the same project when nothing
 *  changes. */
export function bakeProjectDrivers(project: Project): Project {
  const fps = project.meta.fps;
  const assets0 = project.assets;
  const objects = bakeDriversIn(project.objects, assets0, fps);
  let scenesChanged = false;
  const scenes = project.scenes?.map((s) => {
    const objs = bakeDriversIn(s.objects, assets0, fps);
    if (objs === s.objects) return s;
    scenesChanged = true;
    return { ...s, objects: objs };
  });
  let assetsChanged = false;
  const assets = assets0.map((a) => {
    if (a.kind !== 'symbol') return a;
    const objs = bakeDriversIn(a.objects, assets0, fps);
    if (objs === a.objects) return a;
    assetsChanged = true;
    return { ...a, objects: objs };
  });
  if (objects === project.objects && !scenesChanged && !assetsChanged) return project;
  return {
    ...project,
    objects,
    ...(scenesChanged ? { scenes } : {}),
    ...(assetsChanged ? { assets } : {}),
  };
}

/** Drive `prop` of `obj`: remembers the property's own keys (so 'add' adds to them and unbinding
 *  can restore them) and bakes the driven keys at once. */
export function bindDriver(
  obj: SceneObject,
  prop: AnimatableProperty,
  driver: PropertyDriver,
  assets: readonly Asset[],
  fps: number,
): SceneObject {
  const previous = obj.drivers?.[prop];
  // Re-binding keeps the keys from before the FIRST binding, not the baked ones.
  const own = previous ? previous.under ?? [] : obj.tracks[prop] ?? [];
  const d: PropertyDriver = { ...driver };
  if (own.length > 0) d.under = own.map((k) => ({ ...k }));
  else delete d.under;
  return bakeObjectDrivers({ ...obj, drivers: { ...obj.drivers, [prop]: d } }, assets, fps);
}

/** Stop driving `prop`. The baked keys stay as ordinary keys unless `restore`, which puts back the
 *  property's own keys from before it was driven. */
export function unbindDriver(obj: SceneObject, prop: AnimatableProperty, opts: { restore?: boolean } = {}): SceneObject {
  const d = obj.drivers?.[prop];
  if (!d) return obj;
  const drivers = { ...obj.drivers };
  delete drivers[prop];
  const out: SceneObject = { ...obj };
  if (Object.keys(drivers).length > 0) out.drivers = drivers;
  else delete out.drivers;
  if (opts.restore) {
    const tracks = { ...obj.tracks };
    if (d.under && d.under.length > 0) tracks[prop] = d.under.map((k) => ({ ...k }));
    else delete tracks[prop];
    out.tracks = tracks;
  }
  return out;
}

/** Ids of the data tables drivers in the project read (so deleting a table can warn). */
export function driverDataAssetIds(project: Project): Set<string> {
  const ids = new Set<string>();
  const scan = (objs: SceneObject[]) => {
    for (const o of objs) {
      for (const d of Object.values(o.drivers ?? {})) if (d?.source.kind === 'data') ids.add(d.source.assetId);
    }
  };
  scan(project.objects);
  for (const s of project.scenes ?? []) scan(s.objects);
  for (const a of project.assets) if (a.kind === 'symbol') scan(a.objects);
  return ids;
}

/** An audio driver source from per-frame loudness (`frameLoudness`), scaled so the loudest frame
 *  is 1: a driver's `scale` is then the value at the loudest moment. */
export function audioDriverSource(levels: readonly number[], fps: number, start: number, assetId?: string): AudioDriverSource {
  let peak = 0;
  for (const v of levels) if (Number.isFinite(v) && v > peak) peak = v;
  return {
    kind: 'audio',
    ...(assetId ? { assetId } : {}),
    start: Math.max(0, start),
    fps,
    levels: levels.map((v) => (peak > 0 && Number.isFinite(v) ? Math.min(1, Math.max(0, v / peak)) : 0)),
  };
}

/** A short description of what drives a property ("Sales: units", "audio loudness"). */
export function describeDriverSource(source: DriverSource, assets: readonly Asset[]): string {
  if (source.kind === 'audio') {
    const a = source.assetId ? assets.find((x) => x.id === source.assetId) : undefined;
    return `${a ? `${a.name} ` : 'audio '}loudness`;
  }
  const t = assets.find((x) => x.id === source.assetId);
  return `${t ? t.name : 'missing table'}: ${source.column}`;
}
