// Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers), agent surface. Root object
// list (MCP scopes it to a scene or symbol); fail loud. Drivers bake into the property's keys at
// once, and setDataTable re-bakes everything a table drives.
import {
  DRIVABLE_PROPERTIES, audioDriverSource, bakeProjectDrivers, bindDriver as bindEngine, isDrivableProperty, newId,
  unbindDriver as unbindEngine,
  type AnimatableProperty, type DataAsset, type EasingName, type Project, type PropertyDriver,
} from '@savig/engine';
import { parseDataTable } from '@savig/services';
import { wavLevels } from './lipSync';

export interface DataTableInput {
  /** CSV, TSV or JSON text (with `fileName` deciding the format when given). */
  text?: string;
  fileName?: string;
  /** Or the table itself. */
  columns?: string[];
  rows?: DataAsset['rows'];
  id?: string;
  name?: string;
}

function tableData(input: DataTableInput): { columns: string[]; rows: DataAsset['rows'] } {
  if (input.text !== undefined) return parseDataTable(input.text, input.fileName ?? '');
  if (!Array.isArray(input.columns) || !Array.isArray(input.rows)) throw new Error('savig/core: a data table needs `text`, or `columns` and `rows`');
  // Round-trip through JSON rows so cells get the importer's clean-up and limits.
  return parseDataTable(JSON.stringify([input.columns, ...input.rows]), 'table.json');
}

/** Add a data table to the Library. */
export function addDataTable(project: Project, input: DataTableInput): { project: Project; id: string } {
  const id = input.id ?? newId();
  if (project.assets.some((a) => a.id === id)) throw new Error(`savig/core: asset id "${id}" is taken`);
  const { columns, rows } = tableData(input);
  const file = input.fileName?.replace(/^.*[\\/]/, '');
  const asset: DataAsset = {
    id,
    kind: 'data',
    name: input.name ?? (file?.replace(/\.[a-z]+$/i, '') || 'Data'),
    columns,
    rows,
    ...(file ? { fileName: file } : {}),
  };
  return { project: { ...project, assets: [...project.assets, asset] }, id };
}

/** Replace a table's rows (a re-import); every property it drives, anywhere, re-bakes. */
export function setDataTable(project: Project, id: string, input: Omit<DataTableInput, 'id'>): Project {
  const old = project.assets.find((a): a is DataAsset => a.id === id && a.kind === 'data');
  if (!old) throw new Error(`savig/core: no data table with id "${id}"`);
  const { columns, rows } = tableData(input);
  const next: DataAsset = { ...old, columns, rows, ...(input.name ? { name: input.name } : {}), ...(input.fileName ? { fileName: input.fileName.replace(/^.*[\\/]/, '') } : {}) };
  return bakeProjectDrivers({ ...project, assets: project.assets.map((a) => (a.id === id ? next : a)) });
}

export interface DriverShaping {
  scale?: number;
  offset?: number;
  smoothing?: number;
  mode?: 'replace' | 'add';
}

export interface DataDriverInput extends DriverShaping {
  table: string;
  column: string;
  timeColumn?: string;
  every?: number;
  start?: number;
  easing?: EasingName;
}

function requireDrivable(project: Project, objectId: string, property: string): void {
  if (!project.objects.some((o) => o.id === objectId)) throw new Error(`savig/core: no object with id "${objectId}"`);
  if (!isDrivableProperty(property)) throw new Error(`savig/core: "${property}" can't be driven (use one of ${DRIVABLE_PROPERTIES.join(', ')})`);
}

function shaping(s: DriverShaping): Omit<PropertyDriver, 'source'> {
  for (const k of ['scale', 'offset', 'smoothing'] as const) {
    if (s[k] !== undefined && !Number.isFinite(s[k])) throw new Error(`savig/core: driver ${k} must be a finite number`);
  }
  if (s.mode !== undefined && s.mode !== 'replace' && s.mode !== 'add') throw new Error('savig/core: driver mode is "replace" or "add"');
  return {
    ...(s.scale !== undefined && s.scale !== 1 ? { scale: s.scale } : {}),
    ...(s.offset ? { offset: s.offset } : {}),
    ...(s.smoothing && s.smoothing > 0 ? { smoothing: s.smoothing } : {}),
    ...(s.mode === 'add' ? { mode: 'add' as const } : {}),
  };
}

/** Drive `property` of an object with any driver (already shaped). Bakes at once. */
export function setDriver(project: Project, objectId: string, property: AnimatableProperty, driver: PropertyDriver): Project {
  requireDrivable(project, objectId, property);
  return {
    ...project,
    objects: project.objects.map((o) => (o.id === objectId ? bindEngine(o, property, driver, project.assets, project.meta.fps) : o)),
  };
}

/** Drive `property` of an object from a data-table column. Rows land every `every` seconds from
 *  `start` (default one per frame from 0) or at `timeColumn`'s seconds; `easing` between rows. */
export function bindDataDriver(project: Project, objectId: string, property: AnimatableProperty, input: DataDriverInput): Project {
  const table = project.assets.find((a): a is DataAsset => a.id === input.table && a.kind === 'data');
  if (!table) throw new Error(`savig/core: no data table with id "${input.table}"`);
  for (const c of [input.column, input.timeColumn]) {
    if (c !== undefined && !table.columns.includes(c)) throw new Error(`savig/core: table "${table.name}" has no column "${c}" (it has ${table.columns.join(', ')})`);
  }
  if (input.every !== undefined && !(input.every > 0)) throw new Error('savig/core: every must be > 0 seconds');
  return setDriver(project, objectId, property, {
    source: {
      kind: 'data',
      assetId: table.id,
      column: input.column,
      ...(input.timeColumn !== undefined ? { timeColumn: input.timeColumn } : {}),
      ...(input.every !== undefined ? { every: input.every } : {}),
      ...(input.start ? { start: input.start } : {}),
      ...(input.easing && input.easing !== 'linear' ? { easing: input.easing } : {}),
    },
    ...shaping(input),
  });
}

export interface AudioDriverInput extends DriverShaping {
  /** WAV bytes, or per-frame loudness already measured (`levels`, at the project fps). */
  wav?: Uint8Array;
  levels?: number[];
  /** The rate `levels` were measured at (default the project fps). They are kept as given; a
   *  level of 1 is the loudest only after `wav` measuring, which normalises. */
  levelsFps?: number;
  /** Second the sound starts on the timeline (default 0). */
  start?: number;
  /** Library audio asset it came from (information only). */
  assetId?: string;
}

/** Drive `property` from loudness. Measured from `wav`, the loudest frame is 1 (so `scale` is the
 *  value at the peak); given `levels` (0..1) are used as they are. */
export function bindAudioDriver(project: Project, objectId: string, property: AnimatableProperty, input: AudioDriverInput): Project {
  const fps = project.meta.fps;
  if (input.levels) {
    const rate = input.levelsFps ?? fps;
    if (!(rate > 0) || !input.levels.every((v) => Number.isFinite(v))) throw new Error('savig/core: levels must be finite numbers at a positive fps');
    const levels = input.levels.map((v) => Math.min(1, Math.max(0, v)));
    return setDriver(project, objectId, property, {
      source: { kind: 'audio', ...(input.assetId ? { assetId: input.assetId } : {}), start: Math.max(0, input.start ?? 0), fps: rate, levels },
      ...shaping(input),
    });
  }
  if (!input.wav) throw new Error('savig/core: an audio driver needs `wav` bytes or `levels`');
  return setDriver(project, objectId, property, { source: audioDriverSource(wavLevels(input.wav, fps), fps, input.start ?? 0, input.assetId), ...shaping(input) });
}

/** Stop driving `property`: its baked keys stay, or with `restore` its own keys come back. */
export function unbindDriver(project: Project, objectId: string, property: AnimatableProperty, opts: { restore?: boolean } = {}): Project {
  const obj = project.objects.find((o) => o.id === objectId);
  if (!obj) throw new Error(`savig/core: no object with id "${objectId}"`);
  if (!obj.drivers?.[property]) throw new Error(`savig/core: "${property}" of "${objectId}" has no driver`);
  return { ...project, objects: project.objects.map((o) => (o === obj ? unbindEngine(o, property, opts) : o)) };
}
