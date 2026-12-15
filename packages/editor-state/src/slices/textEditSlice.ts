// Rich text editing (roadmap 17 slice 2, spec 2026-12-15-rich-text-design): a text object open
// for typing on the Stage, its selection (code points), and the edits that keep per-character
// styles on the characters they belong to. Line breaks re-bake in `commit` (autoBakeTextBreaks).
import { applyTextStyle as applyTextStyleEngine, setTextContent as setTextContentEngine, type TextAsset, type TextSpanStyle } from '@savig/engine';
import { selectActiveObjects } from '../selectors';
import { lockedInScene } from '../store-internals';
import type { EditorState, SliceCreator } from '../store-internals';

type TextEditKeys = 'beginTextEdit' | 'endTextEdit' | 'setTextEditSelection' | 'setTextContent' | 'applyTextStyle';

/** The text asset of the selected object, when it is an editable (unlocked) text. */
function selectedText(s: EditorState): { asset: TextAsset; objectId: string } | null {
  const objects = selectActiveObjects(s);
  const obj = objects.find((o) => o.id === s.selectedObjectId);
  if (!obj) return null;
  const asset = s.history.present.assets.find((a) => a.id === obj.assetId);
  if (!asset || asset.kind !== 'text') return null;
  if (lockedInScene(objects, obj)) return null;
  return { asset, objectId: obj.id };
}

export const createTextEditSlice: SliceCreator<TextEditKeys> = (set, get) => ({
  beginTextEdit(objectId) {
    const s = get();
    const objects = selectActiveObjects(s);
    const obj = objects.find((o) => o.id === objectId);
    const asset = obj && s.history.present.assets.find((a) => a.id === obj.assetId);
    if (!obj || !asset || asset.kind !== 'text') return;
    if (lockedInScene(objects, obj)) {
      get().pushToast('error', "Can't edit a locked object.");
      return;
    }
    if (s.selectedObjectId !== objectId) get().selectObject(objectId);
    const n = Array.from(asset.content).length;
    set({ textEdit: { objectId, start: 0, end: n } });
  },
  endTextEdit() {
    if (get().textEdit) set({ textEdit: null });
  },
  setTextEditSelection(start, end) {
    const t = get().textEdit;
    if (!t) return;
    const s = Math.max(0, Math.min(start, end));
    const e = Math.max(start, end);
    if (t.start === s && t.end === e) return;
    set({ textEdit: { ...t, start: s, end: e } });
  },
  setTextContent(content) {
    const s = get();
    const sel = selectedText(s);
    if (!sel || sel.asset.content === content) return;
    const project = s.history.present;
    const next = setTextContentEngine(sel.asset, content);
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === sel.asset.id ? next : a)) });
  },
  applyTextStyle(patch: TextSpanStyle) {
    const s = get();
    const sel = selectedText(s);
    if (!sel) return;
    const t = s.textEdit;
    // While typing, a style goes on the selected characters; otherwise on the whole block.
    const [start, end] = t && t.objectId === sel.objectId ? [t.start, t.end] : [0, 0];
    const next = applyTextStyleEngine(sel.asset, start, end, patch);
    if (next === sel.asset) return;
    const project = s.history.present;
    get().commit({ ...project, assets: project.assets.map((a) => (a.id === sel.asset.id ? next : a)) });
  },
});
