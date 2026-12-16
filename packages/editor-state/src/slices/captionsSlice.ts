// Captions (roadmap 19, spec 2026-12-16-captions-design): caption tracks on the document, each
// change one undo step; `showCaptions` is a view preference for the editor's overlay.
import { newId, parseCaptions, type CaptionTrack } from '@savig/engine';
import { type SliceCreator } from '../store-internals';

export const createCaptionsSlice: SliceCreator<'importCaptions' | 'removeCaptionTrack' | 'setDefaultCaptionTrack' | 'toggleCaptions'> = (set, get) => ({
  importCaptions(text, opts) {
    let cues;
    try {
      cues = parseCaptions(text);
    } catch (err) {
      get().pushToast('error', (err as Error).message);
      return null;
    }
    const project = get().history.present;
    const label = (opts?.label ?? '').trim() || `Captions ${(project.captions?.length ?? 0) + 1}`;
    const track: CaptionTrack = { id: `captions-${newId()}`, label, cues };
    if (opts?.lang) track.lang = opts.lang;
    get().commit({ ...project, captions: [...(project.captions ?? []), track] });
    set({ showCaptions: true });
    get().pushToast('info', `Imported ${cues.length} caption${cues.length === 1 ? '' : 's'} (${label}).`);
    return track.id;
  },
  removeCaptionTrack(id) {
    const project = get().history.present;
    const rest = id === undefined ? [] : (project.captions ?? []).filter((t) => t.id !== id);
    if (rest.length === (project.captions?.length ?? 0)) return;
    const next = { ...project };
    if (rest.length) next.captions = rest;
    else delete next.captions;
    get().commit(next);
  },
  setDefaultCaptionTrack(id) {
    const project = get().history.present;
    if (!project.captions?.some((t) => t.id === id)) return;
    get().commit({
      ...project,
      captions: project.captions.map((t) => {
        if (t.id === id) return { ...t, default: true as const };
        const copy = { ...t };
        delete copy.default;
        return copy;
      }),
    });
  },
  toggleCaptions() {
    set({ showCaptions: !get().showCaptions });
  },
});
