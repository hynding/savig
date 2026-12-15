// Break Apart and Distribute to Layers (roadmap 16, item 3.2). Pure scene edits over one object
// list (the root, a scene, or a symbol's objects) plus the project's assets, shared by the editor
// store and the headless `@savig/core` builders.
//
// Break Apart, per selected object (Flash semantics, one level at a time):
// - a group dissolves into its children (the group transform is baked in, as Ungroup does);
// - a symbol instance becomes a group of independent copies of the symbol's contents (keeping the
//   instance's id, transform and animation), so it can be edited without touching the symbol;
// - a text of several characters becomes one text per character, each drawn where it was;
// - a one-character text becomes a filled shape (its outline), when an outliner is available.
//
// Distribute to Layers: each selected object (or each child of a selected group) moves out of its
// groups to the top of the list, so it gets its own Layers row and timeline, named after its
// symbol or its letter.
import {
  bakeGroupIntoChild,
  buttonStatesOf,
  isRichText,
  mapPoint,
  sampleObject,
  type Asset,
  type Keyframe,
  type PathData,
  type SceneObject,
  type SymbolAsset,
  type TextAsset,
  type VectorAsset,
} from '@savig/engine';
import { resolveObjectAnchor } from './snapping';
import { charStarts, getTextOutliner, type TextMeasureInput, type TextOutlineRegion } from './textMeasure';

export interface SceneEditResult {
  objects: SceneObject[];
  assets: Asset[];
  /** What to select afterwards. */
  selected: string[];
  /** Plain-language notes about anything that could not carry over (shown to the user / agent). */
  notes: string[];
  /** Objects left alone, with the reason. */
  skipped: { id: string; reason: string }[];
}

export interface BreakApartOptions {
  /** Playhead (seconds) for resolving anchors of animated geometry. Default 0. */
  time?: number;
  /** Outlines for one-character texts. Default: the registered `TextOutliner`. */
  outline?: (t: TextMeasureInput) => TextOutlineRegion[] | null;
}

const TRANSFORM_PROPS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'skewX', 'skewY', 'rotationX', 'rotationY'] as const;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Fresh ids that avoid every object and asset id seen so far. */
function idFactory(objects: SceneObject[], assets: Asset[]) {
  const taken = new Set<string>([...objects.map((o) => o.id), ...assets.map((a) => a.id)]);
  return (want: string): string => {
    let id = want;
    for (let n = 2; taken.has(id); n++) id = `${want}-${n}`;
    taken.add(id);
    return id;
  };
}

/** Siblings of `parentId` (undefined = top level) in stacking order. */
function siblingsInOrder(objects: SceneObject[], parentId: string | undefined): SceneObject[] {
  return objects
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => o.parentId === parentId)
    .sort((a, b) => a.o.zOrder - b.o.zOrder || a.i - b.i)
    .map(({ o }) => o);
}

/** Renumber one sibling set 0..n-1 in the given order (other objects untouched). */
function restack(objects: SceneObject[], order: string[]): SceneObject[] {
  const z = new Map(order.map((id, i) => [id, i] as const));
  return objects.map((o) => (z.has(o.id) && o.zOrder !== z.get(o.id) ? { ...o, zOrder: z.get(o.id)! } : o));
}

function hasTransformAnimation(o: SceneObject): boolean {
  if (o.motionPath) return true;
  if (TRANSFORM_PROPS.some((p) => (o.tracks[p]?.length ?? 0) > 0)) return true;
  return !!o.drivers && TRANSFORM_PROPS.some((p) => o.drivers?.[p] !== undefined);
}

function absoluteAnchor(o: SceneObject, assets: Asset[], time: number): { x: number; y: number } {
  const asset = assets.find((a) => a.id === o.assetId);
  const r = resolveObjectAnchor(o, asset, sampleObject(o, time, asset?.kind === 'vector' ? asset.primitive : undefined));
  return r ? { x: r.anchorX, y: r.anchorY } : { x: o.anchorX, y: o.anchorY };
}

// ------------------------------------------------------------------ break apart

/** Break apart `ids` (in order). Locked objects, frame-by-frame layers, bones, masks and texts on
 *  a path are skipped with a reason. */
export function breakApart(objects: SceneObject[], assets: Asset[], ids: string[], opts: BreakApartOptions = {}): SceneEditResult {
  const time = opts.time ?? 0;
  const outline = opts.outline ?? getTextOutliner() ?? (() => null);
  let state = { objects, assets };
  const selected: string[] = [];
  const notes: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const id of ids) {
    const obj = state.objects.find((o) => o.id === id);
    if (!obj) continue;
    const asset = state.assets.find((a) => a.id === obj.assetId);
    const why = refusal(obj, state.objects);
    if (why) {
      skipped.push({ id, reason: why });
      continue;
    }
    let r: { objects: SceneObject[]; assets: Asset[]; selected: string[] } | string;
    if (obj.isGroup) r = breakGroup(state.objects, state.assets, obj, time);
    else if (asset?.kind === 'symbol') r = breakInstance(state.objects, state.assets, obj, asset, notes);
    else if (asset?.kind === 'text') {
      if (obj.textPath) r = 'it is set on a path';
      else if (obj.isMask) r = 'it is a mask';
      else if (isRichText(asset)) r = 'it has several lines or styles (rich text)';
      else r = Array.from(asset.content).length > 1
        ? breakText(state.objects, state.assets, obj, asset, notes)
        : outlineText(state.objects, state.assets, obj, asset, outline, notes);
    } else r = 'it is already a shape';
    if (typeof r === 'string') {
      skipped.push({ id, reason: r });
      continue;
    }
    state = { objects: r.objects, assets: r.assets };
    selected.push(...r.selected);
  }
  return { ...state, selected, notes: [...new Set(notes)], skipped };
}

function refusal(obj: SceneObject, objects: SceneObject[]): string | null {
  if (obj.frames) return 'it is a frame-by-frame layer';
  if (obj.bone) return 'it is a bone';
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  let cur: SceneObject | undefined = obj;
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    if (cur.locked) return 'it is locked';
    seen.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return null;
}

/** Ungroup: bake the group's transform into each child and put them where the group was. */
function breakGroup(objects: SceneObject[], assets: Asset[], group: SceneObject, time: number) {
  const children = siblingsInOrder(objects, group.id);
  const freed = new Map<string, SceneObject>();
  for (const c of children) {
    const a = absoluteAnchor(c, assets, time);
    const baked: SceneObject = { ...bakeGroupIntoChild(group, c, a.x, a.y), parentId: group.parentId };
    if (group.parentId === undefined) delete baked.parentId;
    if (group.frameKeyId !== undefined) baked.frameKeyId = group.frameKeyId;
    freed.set(c.id, baked);
  }
  const order = siblingsInOrder(objects, group.parentId).flatMap((o) => (o.id === group.id ? children.map((c) => c.id) : [o.id]));
  const next = objects.filter((o) => o.id !== group.id).map((o) => freed.get(o.id) ?? o);
  return { objects: restack(next, order), assets, selected: children.map((c) => c.id) };
}

/** A symbol instance becomes a group (same id, transform and animation) of independent copies of
 *  the symbol's objects; drawings and texts get their own assets so editing them leaves the
 *  symbol alone. Nested instances stay instances (break them apart again to go deeper). */
function breakInstance(objects: SceneObject[], assets: Asset[], inst: SceneObject, symbol: SymbolAsset, notes: string[]) {
  let source = symbol.objects;
  if (source.length === 0) return 'the symbol is empty';
  if (symbol.button) {
    // Keep what the Up state shows; Over / Down / Hit content would otherwise all draw at once.
    const byId = new Map(source.map((o) => [o.id, o] as const));
    const keep = new Set(source.filter((o) => buttonStatesOf(o, byId).includes('up')).map((o) => o.id));
    source = source.filter((o) => keep.has(o.id) && (!o.parentId || keep.has(o.parentId) || !byId.has(o.parentId)));
    notes.push('A button breaks apart into its Up state; its Over, Down and Hit content is dropped.');
  }
  const fresh = idFactory(objects, assets);
  const idMap = new Map(source.map((o) => [o.id, fresh(`${inst.id}-${o.id}`)] as const));
  const mapId = (id: string | undefined) => (id !== undefined ? idMap.get(id) ?? id : id);
  const opacity = inst.base.opacity;
  const newAssets: Asset[] = [];
  const copies = source.map((o) => {
    const c = clone(o);
    c.id = idMap.get(o.id)!;
    c.parentId = o.parentId && idMap.has(o.parentId) ? idMap.get(o.parentId) : inst.id;
    delete c.buttonStates;
    if (c.maskedBy !== undefined) c.maskedBy = mapId(c.maskedBy);
    if (c.textPath) c.textPath = { ...c.textPath, pathObjectId: mapId(c.textPath.pathObjectId)! };
    if (c.skin) c.skin = { ...c.skin, bones: c.skin.bones.map((b) => mapId(b)!) };
    if (c.boolean) c.boolean = { ...c.boolean, operandIds: c.boolean.operandIds.map((b) => mapId(b)!) };
    const a = assets.find((x) => x.id === o.assetId);
    if (a && (a.kind === 'vector' || a.kind === 'text')) {
      const copy = { ...clone(a), id: fresh(`${c.id}-asset`) };
      newAssets.push(copy);
      c.assetId = copy.id;
    }
    // Groups don't composite opacity (only instances do), so the instance's opacity moves onto
    // the drawings directly inside it.
    if (c.parentId === inst.id && opacity !== 1) {
      c.base = { ...c.base, opacity: c.base.opacity * opacity };
      if (c.tracks.opacity) c.tracks = { ...c.tracks, opacity: c.tracks.opacity.map((k) => ({ ...k, value: (k.value as number) * opacity })) };
    }
    return c;
  });
  const group: SceneObject = { ...inst, isGroup: true, assetId: '', base: { ...inst.base, opacity: 1 } };
  if (inst.tracks.opacity?.length) {
    notes.push("The instance's opacity animation can't carry over to a group and was dropped.");
    const tracks = { ...group.tracks };
    delete tracks.opacity;
    group.tracks = tracks;
  }
  if (inst.symbolTime || inst.symbolTimeTrack?.length || inst.freezeFirstFrame) {
    notes.push("The instance's own timing (loop, speed, time remap, first frame) was dropped: the contents now play on the main timeline.");
  }
  delete group.symbolTime;
  delete group.symbolTimeTrack;
  delete group.freezeFirstFrame;
  if (symbol.clip) notes.push("The symbol's clip-to-box doesn't apply to the broken-apart copy.");
  if (symbol.scale9) notes.push("9-slice scaling doesn't apply to the broken-apart copy.");
  const next = objects.map((o) => (o.id === inst.id ? group : o));
  return { objects: [...next, ...copies], assets: [...assets, ...newAssets], selected: [inst.id] };
}

function textInput(asset: TextAsset): TextMeasureInput {
  return { content: asset.content, fontSize: asset.fontSize, fontFamily: asset.fontFamily, textAnchor: asset.textAnchor };
}

/** One text per (non-blank) character, each where it was drawn. A text without transform
 *  animation gets each letter's pivot at the letter's centre; an animated one keeps every
 *  letter's pivot on the original pivot so the animation plays exactly as before. */
function breakText(objects: SceneObject[], assets: Asset[], obj: SceneObject, asset: TextAsset, notes: string[]) {
  const chars = Array.from(asset.content);
  const starts = charStarts(textInput(asset));
  const fresh = idFactory(objects, assets);
  const animated = hasTransformAnimation(obj);
  const letters: SceneObject[] = [];
  const newAssets: TextAsset[] = [];
  chars.forEach((ch, i) => {
    if (ch.trim() === '') return;
    const id = fresh(`${obj.id}-${i + 1}`);
    const a: TextAsset = { ...asset, id: fresh(`${id}-asset`), name: ch, content: ch };
    delete a.textAnchor;
    newAssets.push(a);
    const dx = starts[i];
    const letter: SceneObject = { ...clone(obj), id, name: ch, assetId: a.id };
    delete letter.textAnimator;
    delete letter.anchorMode;
    if (animated) {
      // Pivot stays on the original pivot (a' = a - d), and the translation moves by d so the
      // pivot's world point is unchanged: W'(p) = t + d + a - d + M(p - a + d) = W(p + d).
      letter.anchorX = obj.anchorX - dx;
      letter.anchorY = obj.anchorY;
      shiftPosition(letter, dx, 0);
    } else {
      const w = Math.max(0, starts[i + 1] - starts[i]);
      const pivot = { x: w / 2, y: asset.fontSize / 2 };
      const at = mapPoint(obj.base, obj.anchorX, obj.anchorY, pivot.x + dx, pivot.y);
      letter.anchorX = pivot.x;
      letter.anchorY = pivot.y;
      letter.base = { ...obj.base, x: at.x - pivot.x, y: at.y - pivot.y };
    }
    letters.push(letter);
  });
  if (letters.length === 0) return 'it has no visible characters';
  if (obj.textAnimator) notes.push('The per-character text animation was dropped; animate the letters directly.');
  const order = siblingsInOrder(objects, obj.parentId).flatMap((o) => (o.id === obj.id ? letters.map((l) => l.id) : [o.id]));
  const next = objects.flatMap((o) => (o.id === obj.id ? letters : [o]));
  return { objects: restack(next, order), assets: [...assets, ...newAssets], selected: letters.map((l) => l.id) };
}

/** Translate an object's position by (dx, dy) everywhere it is stored: base, x/y keys, a motion
 *  path, and x/y drivers (their offset, and the keys they restore on unbind). */
function shiftPosition(o: SceneObject, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  o.base = { ...o.base, x: o.base.x + dx, y: o.base.y + dy };
  const shiftKeys = (keys: Keyframe[] | undefined, d: number) => keys?.map((k) => (typeof k.value === 'number' ? { ...k, value: k.value + d } : k));
  if (o.tracks.x) o.tracks = { ...o.tracks, x: shiftKeys(o.tracks.x, dx) };
  if (o.tracks.y) o.tracks = { ...o.tracks, y: shiftKeys(o.tracks.y, dy) };
  if (o.motionPath) {
    o.motionPath = {
      ...o.motionPath,
      path: { ...o.motionPath.path, nodes: o.motionPath.path.nodes.map((n) => ({ ...n, anchor: { x: n.anchor.x + dx, y: n.anchor.y + dy } })) },
    };
  }
  if (o.drivers) {
    const drivers = { ...o.drivers };
    for (const [prop, d] of [['x', dx], ['y', dy]] as const) {
      const drv = drivers[prop];
      if (!drv || d === 0) continue;
      // 'add' drivers sit on top of the (already shifted) own keys or base; 'replace' ones carry it.
      drivers[prop] = {
        ...drv,
        ...(drv.mode === 'add' ? {} : { offset: (drv.offset ?? 0) + d }),
        ...(drv.under ? { under: shiftKeys(drv.under, d) } : {}),
      };
    }
    o.drivers = drivers;
  }
}

/** A one-character text becomes a filled drawing with the same id, transform and animation. */
function outlineText(
  objects: SceneObject[],
  assets: Asset[],
  obj: SceneObject,
  asset: TextAsset,
  outline: (t: TextMeasureInput) => TextOutlineRegion[] | null,
  notes: string[],
) {
  if (asset.content.trim() === '') return 'it has no visible characters';
  const regions = outline(textInput(asset));
  if (!regions || regions.length === 0 || regions[0].path.nodes.length < 2) return "its outline isn't available here";
  const rings: PathData[] = [...regions[0].rings, ...regions.slice(1).flatMap((r) => [r.path, ...r.rings])];
  const fresh = idFactory(objects, assets);
  const shape: VectorAsset = {
    id: fresh(`${obj.id}-outline`),
    kind: 'vector',
    name: `${asset.content} outline`,
    shapeType: 'path',
    path: regions[0].path,
    ...(rings.length > 0 ? { compoundRings: rings } : {}),
    style: {
      fill: asset.fill,
      stroke: asset.stroke ?? 'none',
      strokeWidth: asset.strokeWidth ?? 0,
      ...(asset.fillSwatch ? { fillSwatch: asset.fillSwatch } : {}),
      ...(asset.strokeSwatch ? { strokeSwatch: asset.strokeSwatch } : {}),
    },
  };
  const next: SceneObject = { ...obj, assetId: shape.id };
  delete next.anchorMode; // the text's pivot was absolute; it stays exactly where it was
  if (next.textAnimator) {
    delete next.textAnimator;
    notes.push('The text animation was dropped from the outlined letter.');
  }
  return { objects: objects.map((o) => (o.id === obj.id ? next : o)), assets: [...assets, shape], selected: [obj.id] };
}

// ------------------------------------------------------------------ distribute to layers

/** Move each object in `ids` out of its groups to the top level (a selected group distributes its
 *  children and goes away), baking the group transforms in so nothing moves on screen. Each lands
 *  just above the top-level group it came from. Instances still carrying an automatic name take
 *  their symbol's name. Objects in a frame-by-frame layer or under a bone are skipped. */
export function distributeToLayers(objects: SceneObject[], assets: Asset[], ids: string[], opts: { time?: number } = {}): SceneEditResult {
  const time = opts.time ?? 0;
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  const skipped: { id: string; reason: string }[] = [];
  const notes: string[] = [];
  // Expand selected groups into their children.
  const targets: SceneObject[] = [];
  const dissolve = new Set<string>();
  for (const id of ids) {
    const o = byId.get(id);
    if (!o) continue;
    const why = refusal(o, objects);
    if (why) {
      skipped.push({ id, reason: why });
      continue;
    }
    if (o.isGroup) {
      dissolve.add(o.id);
      targets.push(...siblingsInOrder(objects, o.id));
    } else targets.push(o);
  }
  const unique = [...new Map(targets.map((t) => [t.id, t] as const)).values()];
  const moved = new Map<string, SceneObject>();
  const landing = new Map<string, string>(); // moved id -> top-level ancestor it lands above
  for (const t of unique) {
    const chain: SceneObject[] = [];
    let cur = t.parentId ? byId.get(t.parentId) : undefined;
    let blocked: string | null = null;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.frames) blocked = 'it is in a frame-by-frame layer';
      else if (cur.bone) blocked = 'it is attached to a bone';
      chain.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    if (blocked) {
      skipped.push({ id: t.id, reason: blocked });
      continue;
    }
    let o = t;
    for (const g of chain) {
      const a = absoluteAnchor(o, assets, time);
      o = bakeGroupIntoChild(g, o, a.x, a.y);
    }
    o = { ...o };
    delete o.parentId;
    delete o.frameKeyId;
    o = renameAfterSource(o, assets);
    moved.set(o.id, o);
    landing.set(o.id, chain.length ? chain[chain.length - 1].id : o.id);
    if (chain.some((g) => (g.tracks && Object.values(g.tracks).some((k) => (k?.length ?? 0) > 0)) || g.motionPath)) {
      notes.push("An animated group's motion was baked at its first frame.");
    }
  }
  // Groups left empty by the move go away too (unless they are frame layers or bones).
  const remaining = objects.filter((o) => !moved.has(o.id) && !dissolve.has(o.id));
  const empty = new Set(
    objects
      .filter((g) => g.isGroup && !g.frames && !g.bone && !g.isMask && !dissolve.has(g.id))
      .filter((g) => objects.some((c) => c.parentId === g.id) && !remaining.some((c) => c.parentId === g.id))
      .map((g) => g.id),
  );
  const next = [...remaining.filter((o) => !empty.has(o.id)), ...moved.values()];
  // Top-level order: each moved object right above the top-level object it came out of.
  const topBefore = siblingsInOrder(objects, undefined).map((o) => o.id);
  const order: string[] = [];
  const movedOrder = [...moved.keys()];
  for (const id of topBefore) {
    if (!moved.has(id) && !dissolve.has(id) && !empty.has(id)) order.push(id);
    for (const m of movedOrder) if (landing.get(m) === id) order.push(m);
  }
  return {
    objects: restack(next, order),
    assets,
    selected: movedOrder,
    notes: [...new Set(notes)],
    skipped,
  };
}

/** Instances with an automatic name ("Star", "Star 3") take their symbol's name; others keep theirs. */
function renameAfterSource(o: SceneObject, assets: Asset[]): SceneObject {
  const a = assets.find((x) => x.id === o.assetId);
  if (a?.kind !== 'symbol') return o;
  const auto = new RegExp(`^(${a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|Instance|Symbol)( \\d+)?$`);
  return auto.test(o.name) && o.name !== a.name ? { ...o, name: a.name } : o;
}
