// Loop playback range, timeline frame thumbnails and Stage view rotation (roadmap 19, specs
// 2026-12-16-play-range-thumbnails-design and 2026-12-16-view-rotation-time-scrub-design). View state only: nothing here touches the document.
import { type SliceCreator } from '../store-internals';
import { selectEditDuration } from '../selectors';

export const createPlayRangeSlice: SliceCreator<'setPlayRange' | 'setPlayRangeFrames' | 'toggleFrameThumbnails' | 'setViewRotation'> = (set, get) => ({
  setPlayRange(on) {
    if (!on) {
      set({ playRange: null });
      return;
    }
    const s = get();
    const fps = s.history.present.meta.fps;
    const frames = Math.max(1, Math.ceil(selectEditDuration(s) * fps - 1e-6));
    // A selected key range sets the loop; otherwise the whole timeline.
    const sel = s.keySelection;
    if (sel && sel.end > sel.start) {
      const first = Math.max(1, Math.floor(sel.start * fps + 1e-6) + 1);
      const last = Math.max(first, Math.ceil(sel.end * fps - 1e-6));
      set({ playRange: { first, last } });
      return;
    }
    set({ playRange: { first: 1, last: frames } });
  },
  setPlayRangeFrames(first, last) {
    if (!get().playRange || !Number.isFinite(first) || !Number.isFinite(last)) return;
    const a = Math.max(1, Math.round(Math.min(first, last)));
    const b = Math.max(1, Math.round(Math.max(first, last)));
    set({ playRange: { first: a, last: b } });
  },
  toggleFrameThumbnails() {
    set({ frameThumbnails: !get().frameThumbnails });
  },
  setViewRotation(deg) {
    if (!Number.isFinite(deg)) return;
    let r = deg % 360;
    if (r > 180) r -= 360;
    if (r <= -180) r += 360;
    set({ viewRotation: Math.abs(r) < 1e-9 ? 0 : r });
  },
});
