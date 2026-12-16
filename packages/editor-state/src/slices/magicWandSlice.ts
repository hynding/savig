// Magic Wand (roadmap 18, spec 2026-12-16-magic-wand-design): the Lasso's third mode. The Stage
// decodes the clicked picture and finds the region (engine `wandRegion`); this adds the cutout.
import { applyMagicWand, newId } from '@savig/engine';
import { selectActiveObjects, selectActiveScope } from '../selectors';
import { withSceneObjects, type SliceCreator } from '../store-internals';

export const createMagicWandSlice: SliceCreator<'setWandTolerance' | 'setWandContiguous' | 'setWandFill' | 'magicWand'> = (set, get) => ({
  setWandTolerance(n) {
    if (Number.isFinite(n)) set({ wandTolerance: Math.min(100, Math.max(0, Math.round(n))) });
  },
  setWandContiguous(b) {
    set({ wandContiguous: b });
  },
  setWandFill(f) {
    if (f === 'picture' || f === 'color') set({ wandFill: f });
  },
  magicWand(objectId, region) {
    const s = get();
    const project = s.history.present;
    const r = applyMagicWand(selectActiveObjects(s), project.assets, objectId, region, { fill: s.wandFill, id: newId(), assetId: newId() });
    if ('refused' in r) {
      const why: Record<typeof r.refused, string> = {
        'not-an-image': 'The Magic Wand works on an imported picture: click one.',
        locked: 'That picture is locked.',
        empty: 'Nothing to cut out there.',
      };
      s.pushToast('info', why[r.refused]);
      return;
    }
    get().commit({ ...withSceneObjects(project, selectActiveScope(s), r.objects), assets: r.assets });
    get().selectObject(r.id);
  },
});
