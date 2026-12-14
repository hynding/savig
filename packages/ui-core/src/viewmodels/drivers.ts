// Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers): the Inspector's Drivers
// section and the Library's table viewer, as framework-neutral view-models and intents.
import {
  DRIVABLE_PROPERTIES, describeDriverSource,
  type AnimatableProperty, type Asset, type DataAsset, type EasingName, type PropertyDriver, type SceneObject,
} from '@savig/engine';
import { selectActiveObjects, type EditorState } from '@savig/editor-state';
import { modifierLabel } from './inspector';

export interface DriverItemVM {
  property: AnimatableProperty;
  label: string;
  /** "Sales: units", "voice.wav loudness". */
  source: string;
  scale: number;
  offset: number;
  smoothing: number;
  mode: 'replace' | 'add';
  /** The table or column it reads is gone: the track keeps its last bake. */
  missing: boolean;
}

export interface DriverSourceOptionVM {
  /** `data:<assetId>:<column>` or `audio:<clipId>`. */
  value: string;
  label: string;
}

export interface DriversVM {
  items: DriverItemVM[];
  /** Properties this object can drive, with whether each is driven already. */
  properties: { property: AnimatableProperty; label: string; driven: boolean }[];
  /** Columns of every data table, then every audio clip. */
  sources: DriverSourceOptionVM[];
  /** Per table: its columns (for the time-column choice). */
  tables: { id: string; name: string; columns: string[] }[];
}

/** The properties a driver can drive on this object (like the modifier menu: the transform, the
 *  shape's own geometry and primitive params). */
export function drivableFor(obj: SceneObject, asset: Asset | undefined): AnimatableProperty[] {
  const vector = asset?.kind === 'vector' ? asset : undefined;
  const geometry: AnimatableProperty[] =
    vector?.shapeType === 'rect' ? ['width', 'height', 'cornerRadius'] : vector?.shapeType === 'ellipse' ? ['radiusX', 'radiusY'] : [];
  const prim = vector?.primitive;
  const primitive: AnimatableProperty[] = prim
    ? [...(prim.kind === 'polygon' ? ['sides' as const] : ['starPoints' as const, 'innerRatio' as const]), 'primitiveRotation', 'cornerRadius']
    : [];
  const list: AnimatableProperty[] = [
    'x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity', 'skewX', 'skewY', 'rotationX', 'rotationY', ...geometry, ...primitive,
    ...(obj.textPath ? ['textPathOffset' as const] : []),
  ];
  return [...new Set(list)].filter((p) => (DRIVABLE_PROPERTIES as readonly string[]).includes(p));
}

export function driversVM(s: EditorState, objectId: string): DriversVM | null {
  const project = s.history.present;
  const obj = selectActiveObjects(s).find((o) => o.id === objectId);
  if (!obj) return null;
  const asset = project.assets.find((a) => a.id === obj.assetId);
  const drivers = obj.drivers ?? {};
  const tables = project.assets.filter((a): a is DataAsset => a.kind === 'data');
  const items: DriverItemVM[] = (Object.entries(drivers) as [AnimatableProperty, PropertyDriver | undefined][])
    .filter((e): e is [AnimatableProperty, PropertyDriver] => !!e[1])
    .map(([property, d]) => {
      const src = d.source;
      const missing = src.kind === 'data' && !tables.some((t) => t.id === src.assetId && t.columns.includes(src.column));
      return {
        property,
        label: modifierLabel(property),
        source: describeDriverSource(src, project.assets),
        scale: d.scale ?? 1,
        offset: d.offset ?? 0,
        smoothing: d.smoothing ?? 0,
        mode: d.mode ?? 'replace',
        missing,
      };
    });
  const nameOf = (id: string) => project.assets.find((a) => a.id === id)?.name ?? 'audio';
  return {
    items,
    properties: drivableFor(obj, asset).map((p) => ({ property: p, label: modifierLabel(p), driven: !!drivers[p] })),
    sources: [
      ...tables.flatMap((t) => t.columns.map((c) => ({ value: `data:${t.id}:${c}`, label: `${t.name}: ${c}` }))),
      ...project.audioClips.map((c) => ({ value: `audio:${c.id}`, label: `${nameOf(c.assetId)} @ ${c.startTime.toFixed(2)}s loudness` })),
    ],
    tables: tables.map((t) => ({ id: t.id, name: t.name, columns: t.columns })),
  };
}

/** Options the Drivers form gathers before binding. */
export interface DriverFormInput {
  property: AnimatableProperty;
  /** A `DriverSourceOptionVM.value`. */
  source: string;
  scale: number;
  offset: number;
  smoothing: number;
  mode: 'replace' | 'add';
  /** Data only: seconds per row (0 = one frame) or a time column. */
  every?: number;
  timeColumn?: string;
  easing?: EasingName;
}

/** The driver a data-column form describes (audio sources need measuring first, so they are built
 *  by the app). Null for an audio or unknown source. */
export function dataDriverFromForm(input: DriverFormInput): PropertyDriver | null {
  const m = /^data:([^:]+):(.*)$/s.exec(input.source);
  if (!m) return null;
  return {
    source: {
      kind: 'data',
      assetId: m[1],
      column: m[2],
      ...(input.timeColumn ? { timeColumn: input.timeColumn } : {}),
      ...(!input.timeColumn && input.every && input.every > 0 ? { every: input.every } : {}),
      ...(input.easing && input.easing !== 'linear' ? { easing: input.easing } : {}),
    },
    ...shaping(input),
  };
}

/** The scale / offset / smoothing / mode part of a form, leaving defaults out. */
export function shaping(input: Pick<DriverFormInput, 'scale' | 'offset' | 'smoothing' | 'mode'>): Omit<PropertyDriver, 'source'> {
  return {
    ...(input.scale !== 1 ? { scale: input.scale } : {}),
    ...(input.offset !== 0 ? { offset: input.offset } : {}),
    ...(input.smoothing > 0 ? { smoothing: input.smoothing } : {}),
    ...(input.mode === 'add' ? { mode: 'add' as const } : {}),
  };
}

/** The Library's table viewer: the first rows of a data table. */
export function dataTableVM(s: EditorState, assetId: string, maxRows = 200): { name: string; fileName?: string; columns: string[]; rows: string[][]; total: number; usedBy: number } | null {
  const project = s.history.present;
  const t = project.assets.find((a): a is DataAsset => a.id === assetId && a.kind === 'data');
  if (!t) return null;
  let usedBy = 0;
  const scan = (objs: SceneObject[]) => {
    for (const o of objs) for (const d of Object.values(o.drivers ?? {})) if (d?.source.kind === 'data' && d.source.assetId === assetId) usedBy++;
  };
  scan(project.objects);
  for (const sc of project.scenes ?? []) scan(sc.objects);
  for (const a of project.assets) if (a.kind === 'symbol') scan(a.objects);
  return {
    name: t.name,
    ...(t.fileName ? { fileName: t.fileName } : {}),
    columns: t.columns,
    rows: t.rows.slice(0, maxRows).map((r) => r.map((c) => (c === null ? '' : String(c)))),
    total: t.rows.length,
    usedBy,
  };
}
