// Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers): data tables in the Library
// and drivers on object properties. Binding bakes at once; `commit`'s autoBakeDrivers keeps every
// driven track baked afterwards (a table re-import, an fps change, an edit to a driven track).
import { bindDriver as bindDriverEngine, unbindDriver as unbindDriverEngine, isDrivableProperty, type DataAsset } from '@savig/engine';
import { selectActiveObjects, selectActiveScope } from '../selectors';
import { lockedInScene, replaceObjectInScene } from '../store-internals';
import type { SliceCreator } from '../store-internals';

type DriverKeys = 'addDataTable' | 'reimportDataTable' | 'bindDriver' | 'unbindDriver';

export const createDriverSlice: SliceCreator<DriverKeys> = (_set, get) => ({
  addDataTable(table) {
    const project = get().history.present;
    if (project.assets.some((a) => a.id === table.id)) return;
    get().commit({ ...project, assets: [...project.assets, table] });
    get().pushToast('info', `Imported "${table.name}": ${table.rows.length} row${table.rows.length === 1 ? '' : 's'}, ${table.columns.length} column${table.columns.length === 1 ? '' : 's'}.`);
  },
  reimportDataTable(assetId, data) {
    const project = get().history.present;
    const old = project.assets.find((a): a is DataAsset => a.id === assetId && a.kind === 'data');
    if (!old) return;
    const next: DataAsset = { ...old, columns: data.columns, rows: data.rows };
    if (data.fileName) next.fileName = data.fileName;
    // Re-baking every property it drives happens in commit (the table changed).
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === assetId ? next : a)) });
    const missing = [...new Set(old.columns)].filter((c) => !data.columns.includes(c));
    get().pushToast('info', `Re-imported "${old.name}".${missing.length ? ` Columns no longer there: ${missing.join(', ')}.` : ''}`);
  },
  bindDriver(objectId, prop, driver) {
    const s = get();
    const project = s.history.present;
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === objectId);
    if (!obj || !isDrivableProperty(prop)) return;
    if (lockedInScene(objects, obj)) {
      get().pushToast('error', "Can't edit a locked object.");
      return;
    }
    const bound = bindDriverEngine(obj, prop, driver, project.assets, project.meta.fps);
    get().commit(replaceObjectInScene(project, selectActiveScope(s), bound));
  },
  unbindDriver(objectId, prop, opts) {
    const s = get();
    const project = s.history.present;
    const obj = selectActiveObjects(s).find((o) => o.id === objectId);
    if (!obj?.drivers?.[prop]) return;
    get().commit(replaceObjectInScene(project, selectActiveScope(s), unbindDriverEngine(obj, prop, opts)));
  },
});
