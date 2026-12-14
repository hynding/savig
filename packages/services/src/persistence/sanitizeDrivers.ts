import {
  DATA_LIMITS, MAX_DRIVER_KEYS, isDrivableProperty,
  type AnimatableProperty, type Asset, type DataAsset, type DriverSource, type EasingName, type Keyframe, type Project,
  type PropertyDriver, type SceneObject,
} from '@savig/engine';
import { sanitizeAllObjects } from './sanitizeMasks';

// Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers): load-time check. A data table
// keeps only string column names and number / string / null cells, within DATA_LIMITS; a
// malformed one is dropped. A driver on a property that takes none, or with a malformed source,
// is dropped (its baked keys stay as ordinary keys). Audio levels are clamped to 0..1.
const EASINGS: readonly EasingName[] = ['linear', 'easeIn', 'easeOut', 'easeInOut'];
const MAX_LEVELS = 100000;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function cleanTable(a: Record<string, unknown>): DataAsset | null {
  if (typeof a.id !== 'string' || typeof a.name !== 'string' || !Array.isArray(a.columns) || !Array.isArray(a.rows)) return null;
  if (!a.columns.every((c) => typeof c === 'string')) return null;
  const columns = (a.columns as string[]).slice(0, DATA_LIMITS.columns).map((c) => c.slice(0, 200));
  const rows = (a.rows as unknown[]).slice(0, DATA_LIMITS.rows).filter(Array.isArray).map((r) =>
    columns.map((_, i) => {
      const c = (r as unknown[])[i];
      if (finite(c)) return c;
      if (typeof c === 'string') return c.slice(0, DATA_LIMITS.cell);
      return null;
    }),
  );
  return {
    id: a.id,
    kind: 'data',
    name: a.name,
    columns,
    rows,
    ...(typeof a.folderId === 'string' ? { folderId: a.folderId } : {}),
    ...(typeof a.fileName === 'string' ? { fileName: a.fileName.slice(0, 500) } : {}),
  };
}

function cleanKeys(v: unknown): Keyframe[] | null {
  if (!Array.isArray(v) || v.length > MAX_DRIVER_KEYS) return null;
  const ok = v.every((k) => isObj(k) && finite(k.time) && finite(k.value) && k.easing !== undefined);
  return ok ? (v as Keyframe[]) : null;
}

function cleanSource(v: unknown): DriverSource | null {
  if (!isObj(v)) return null;
  if (v.kind === 'data') {
    if (typeof v.assetId !== 'string' || typeof v.column !== 'string') return null;
    return {
      kind: 'data',
      assetId: v.assetId,
      column: v.column,
      ...(typeof v.timeColumn === 'string' ? { timeColumn: v.timeColumn } : {}),
      ...(finite(v.every) && v.every > 0 ? { every: v.every } : {}),
      ...(finite(v.start) && v.start >= 0 ? { start: v.start } : {}),
      ...(EASINGS.includes(v.easing as EasingName) ? { easing: v.easing as EasingName } : {}),
    };
  }
  if (v.kind === 'audio') {
    if (!finite(v.start) || !finite(v.fps) || v.fps <= 0 || v.fps > 1000 || !Array.isArray(v.levels) || v.levels.length > MAX_LEVELS) return null;
    return {
      kind: 'audio',
      ...(typeof v.assetId === 'string' ? { assetId: v.assetId } : {}),
      start: Math.max(0, v.start),
      fps: v.fps,
      levels: v.levels.map((x) => (finite(x) ? Math.min(1, Math.max(0, x)) : 0)),
    };
  }
  return null;
}

function cleanDriver(v: unknown): PropertyDriver | null {
  if (!isObj(v)) return null;
  const source = cleanSource(v.source);
  if (!source) return null;
  const d: PropertyDriver = { source };
  if (finite(v.scale)) d.scale = v.scale;
  if (finite(v.offset)) d.offset = v.offset;
  if (finite(v.smoothing) && v.smoothing > 0) d.smoothing = Math.min(v.smoothing, 60);
  if (v.mode === 'add' || v.mode === 'replace') d.mode = v.mode;
  const under = v.under === undefined ? null : cleanKeys(v.under);
  if (under && under.length > 0) d.under = under;
  return d;
}

function sanitizeObject(o: SceneObject): SceneObject {
  if (!('drivers' in o)) return o;
  const raw = o.drivers as unknown;
  const kept: Partial<Record<AnimatableProperty, PropertyDriver>> = {};
  if (isObj(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      if (!isDrivableProperty(k)) continue;
      const d = cleanDriver(v);
      if (d) kept[k] = d;
    }
  }
  const out = { ...o };
  if (Object.keys(kept).length > 0) out.drivers = kept;
  else delete out.drivers;
  return out;
}

export function sanitizeDrivers(project: Project): Project {
  let p = project;
  if (Array.isArray(p.assets) && p.assets.some((a) => (a as { kind?: unknown })?.kind === 'data')) {
    const assets: Asset[] = [];
    for (const a of p.assets) {
      if ((a as { kind?: unknown })?.kind !== 'data') {
        assets.push(a);
        continue;
      }
      const t = cleanTable(a as unknown as Record<string, unknown>);
      if (t) assets.push(t);
    }
    p = { ...p, assets };
  }
  return sanitizeAllObjects(p, sanitizeObject);
}
