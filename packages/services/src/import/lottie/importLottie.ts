// Lottie import (roadmap 16, spec 2026-12-14-lottie-import): a Lottie (bodymovin) JSON animation
// as an editable Savig project.
//
// Approach: TRANSLATED, not sampled (the opposite of the Lottie export). Each layer becomes a group
// carrying the layer's transform as keyframe tracks with the file's own eases, and each shape inside
// becomes a vector object, so the result edits like hand-made work. A curved position becomes a
// motion path; a hold key becomes a pair of keys; a layer's in and out points become opacity holds;
// a precomposition becomes a symbol; a track matte or a layer mask becomes a mask. What has no Savig
// counterpart is left out and named once in `warnings`, like the SVG import.
import {
  createProject,
  type Asset,
  type ImageAsset,
  type Keyframe,
  type Project,
  type SceneObject,
  type SymbolAsset,
  type TextAsset,
  type VectorAsset,
} from '@savig/engine';
import { LottieImportError } from '../../errors';
import { base64ToBytes } from '../../bytes';
import { importImage } from '../importImage';
import { flattenNodes, groupNode, pushDownOpacity, scaleChannel, setChannel, transformGroups, type IdSource, type ONode } from './build';
import { HOLD_EPSILON, LIMITS, colorToHex, isObj, isStatic, num, numArray, readAnimated, type ImportContext } from './props';
import { buildShapeItems, readPathValue, type ShapeContext } from './shapes';

export interface LottieImportOptions {
  /** Project name; defaults to the animation's `nm`. */
  name?: string;
  /** Prefix for every object and asset id (default "lottie-"). */
  idPrefix?: string;
  /** Files beside the animation (a dotLottie archive's `images/…`), by path, for image assets
   *  that link to a file instead of embedding it. */
  files?: Map<string, Uint8Array>;
}

export interface LottieImportResult {
  project: Project;
  /** Things the import could not carry over, once each. */
  warnings: string[];
}

/** Largest stage side accepted, in pixels. */
const MAX_SIDE = 16384;

/** Blend modes by Lottie `bm` number. */
const BLEND = [
  undefined, 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
] as const;

type Raw = Record<string, unknown>;

/** Shared state of one import. */
interface Session {
  fr: number;
  ids: IdSource;
  warn: (m: string) => void;
  assets: Asset[];
  vectorAssets: VectorAsset[];
  count: { objects: number };
  /** Lottie asset id -> raw asset (precomps and images). */
  rawAssets: Map<string, Raw>;
  /** Lottie asset id -> Savig asset id, once built. */
  built: Map<string, string>;
  /** Precomps being built (cycle guard). */
  building: Set<string>;
  fonts: Map<string, string>;
  files?: Map<string, Uint8Array>;
}

/** Timing of one composition: seconds = (frame - ip) / fr on its own timeline. */
interface CompTiming {
  ip: number;
  /** End of the composition in seconds (for the in/out holds). */
  duration: number;
  depth: number;
}

/** Parse Lottie JSON text (or an already-parsed object) into a Savig project. Throws
 *  `LottieImportError` when the input is not a Lottie animation. */
export function importLottie(source: string | unknown, opts: LottieImportOptions = {}): LottieImportResult {
  let data: unknown = source;
  if (typeof source === 'string') {
    try {
      data = JSON.parse(source);
    } catch {
      throw new LottieImportError('The file is not valid JSON.');
    }
  }
  if (!isObj(data) || !Array.isArray(data.layers)) {
    throw new LottieImportError('The file is not a Lottie animation (it has no layers).');
  }
  const w = num(data.w);
  const h = num(data.h);
  if (!(w > 0) || !(h > 0)) throw new LottieImportError('The Lottie animation has no width or height.');

  const fr = Math.min(240, Math.max(1, num(data.fr, 30)));
  const ip = num(data.ip, 0);
  const op = Math.max(ip + 1, num(data.op, ip + fr));
  const duration = (op - ip) / fr;

  const warnings: string[] = [];
  const warn = (m: string) => {
    if (!warnings.includes(m)) warnings.push(m);
  };
  const prefix = opts.idPrefix ?? 'lottie-';
  const counters = new Map<string, number>();
  const session: Session = {
    fr,
    ids: {
      next: (kind) => {
        const n = (counters.get(kind) ?? 0) + 1;
        counters.set(kind, n);
        return `${prefix}${kind}-${n}`;
      },
    },
    warn,
    assets: [],
    vectorAssets: [],
    count: { objects: 0 },
    rawAssets: new Map(),
    built: new Map(),
    building: new Set(),
    fonts: new Map(),
    files: opts.files,
  };
  if (Array.isArray(data.assets)) {
    for (const a of data.assets.slice(0, LIMITS.objects)) {
      if (isObj(a) && typeof a.id === 'string') session.rawAssets.set(a.id, a);
    }
  }
  const fontList = isObj(data.fonts) && Array.isArray(data.fonts.list) ? data.fonts.list : [];
  for (const f of fontList) {
    if (isObj(f) && typeof f.fName === 'string') session.fonts.set(f.fName, typeof f.fFamily === 'string' ? f.fFamily : f.fName);
  }

  if (data.ddd === 1) warn('3D layers are imported flat.');
  if (Array.isArray(data.markers) && data.markers.length > 0) warn('Lottie markers are not imported.');

  const objects = buildComp(data.layers as unknown[], session, { ip, duration, depth: 0 });
  const project = createProject({
    name: opts.name ?? (typeof data.nm === 'string' && data.nm ? data.nm : 'Lottie animation'),
    width: Math.min(MAX_SIDE, Math.round(w)),
    height: Math.min(MAX_SIDE, Math.round(h)),
    fps: fr,
    duration,
    durationMode: 'manual',
    loop: true,
  });
  return { project: { ...project, assets: [...session.vectorAssets, ...session.assets], objects }, warnings };
}

/** A composition's layer list as Savig objects (flattened, opacity pushed down). */
function buildComp(rawLayers: unknown[], s: Session, timing: CompTiming): SceneObject[] {
  const layers = rawLayers.slice(0, LIMITS.objects).filter(isObj);
  const byInd = new Map<number, Raw>();
  for (const l of layers) if (typeof l.ind === 'number') byInd.set(l.ind, l);
  const ctxFor = (l: Raw): ImportContext => {
    const st = num(l.st, 0);
    const sr = num(l.sr, 1) > 0 ? num(l.sr, 1) : 1;
    return { fr: s.fr, toSeconds: (f) => (st + f * sr - timing.ip) / s.fr, warn: s.warn };
  };

  const nodes: ONode[] = [];
  const nodeByLayer = new Map<Raw, ONode>();
  const pendingMattes: { target: ONode; matte: Raw; tt: number }[] = [];

  for (let li = 0; li < layers.length; li++) {
    const raw = layers[li];
    if (raw.hd === true) continue;
    if (num(raw.ty, -1) === 3) continue; // a null layer only moves its children
    const built = buildLayer(raw, s, timing, ctxFor, byInd);
    if (!built) continue;
    // A matte layer is never drawn: it only reveals the layer it is the matte of.
    if (raw.td === 1 || raw.td === true) built.obj.isMask = true;
    nodeByLayer.set(raw, built);
    nodes.push(built);
    const tt = num(raw.tt, 0);
    if (tt > 0) {
      // The matte is the layer named by `tp`, or (older files) the layer right above.
      const matte = typeof raw.tp === 'number' ? byInd.get(raw.tp) : li > 0 ? layers[li - 1] : undefined;
      if (matte && (matte.td === 1 || matte.td === true || typeof raw.tp === 'number')) pendingMattes.push({ target: built, matte, tt });
      else s.warn('A track matte without its matte layer was left out.');
    }
  }

  for (const { target, matte, tt } of pendingMattes) {
    const m = nodeByLayer.get(matte);
    if (!m) continue;
    m.obj.isMask = true;
    if (tt === 3 || tt === 4) m.obj.maskType = 'luminance';
    if (tt === 2 || tt === 4) m.obj.maskInvert = true;
    applyMask(target, m.obj.id, nodes, s);
  }

  pushDownOpacity(nodes, s.fr);
  return flattenNodes(nodes).objects;
}

/** Mask `target` with mask object `maskId`. A node already masked (by its layer mask) is wrapped
 *  in a group that takes the second mask. */
function applyMask(target: ONode, maskId: string, nodes: ONode[], s: Session): void {
  if (!target.obj.maskedBy) {
    target.obj.maskedBy = maskId;
    return;
  }
  const wrap = groupNode(s.ids.next('group'), `${target.obj.name} (matte)`);
  wrap.obj.maskedBy = maskId;
  const i = nodes.indexOf(target);
  wrap.children!.push(target);
  if (i >= 0) nodes[i] = wrap;
}

/** One layer as a node (with its parent chain, in/out holds and layer masks), or undefined when
 *  it draws nothing. */
function buildLayer(
  raw: Raw,
  s: Session,
  timing: CompTiming,
  ctxFor: (l: Raw) => ImportContext,
  byInd: Map<number, Raw>,
): ONode | undefined {
  const ty = num(raw.ty, -1);
  const name = typeof raw.nm === 'string' && raw.nm ? raw.nm : `Layer ${num(raw.ind, 0)}`;
  if (Array.isArray(raw.ef) && raw.ef.length > 0) s.warn('Layer effects are not imported.');
  if (raw.ddd === 1) s.warn('3D layers are imported flat.');
  const ctx = ctxFor(raw);
  const compSeconds = (f: number) => (f - timing.ip) / s.fr;
  const layerIp = num(raw.ip, timing.ip);
  const layerOp = num(raw.op, timing.ip + timing.duration * s.fr);
  if (layerOp <= layerIp || compSeconds(layerOp) <= 0 || compSeconds(layerIp) >= timing.duration) return undefined;

  const { top, leaf, opacity } = transformGroups(raw.ks, ctx, s.ids, name, { autoOrient: raw.ao === 1 });
  const blend = BLEND[num(raw.bm, 0)];
  if (blend) top.obj.blendMode = blend;

  const sctx: ShapeContext = { ...ctx, ids: s.ids, assets: s.vectorAssets, count: s.count };
  let content: ONode[];
  if (ty === 4) content = buildShapeItems(raw.shapes, sctx, { paints: [], trims: [] }, 0);
  else if (ty === 1) content = solidNodes(raw, sctx);
  else if (ty === 0) content = precompNodes(raw, s, timing, ctx);
  else if (ty === 2) content = imageNodes(raw, s);
  else if (ty === 5) content = textNodes(raw, s);
  else {
    s.warn('Some layers of an unknown kind were left out.');
    return undefined;
  }
  if (content.length === 0) return undefined;
  leaf.children!.push(...content);

  // In and out points: opacity holds, folded into the layer's opacity when it doesn't animate.
  const window = windowTrack(compSeconds(layerIp), compSeconds(layerOp), timing.duration);
  let node = top;
  if (window) {
    if (typeof opacity === 'number') setChannel(top.obj, 'opacity', scaleChannel(window, opacity));
    else {
      const wrap = groupNode(s.ids.next('group'), `${name} (in/out)`);
      setChannel(wrap.obj, 'opacity', window);
      wrap.children!.push(top);
      node = wrap;
    }
  }

  node = withParents(node, raw, s, ctxFor, byInd);

  const masks = Array.isArray(raw.masksProperties) ? raw.masksProperties.filter(isObj) : [];
  if (masks.length > 0) {
    const mask = layerMaskNode(raw, masks, s, ctx, ctxFor, byInd, name);
    if (mask) {
      // The mask and the layer sit side by side in a wrapper, so the layer keeps its place in the
      // stack and the wrapper can still take a track matte.
      const wrap = groupNode(s.ids.next('group'), `${name} (masked)`);
      node.obj.maskedBy = mask.obj.id;
      wrap.children!.push(mask, node);
      node = wrap;
    }
  }
  return node;
}

/** Wrap `node` in its Lottie parents' transforms, nearest parent innermost. A parent passes its
 *  transform but not its opacity, and its own in/out points don't hide the child. */
function withParents(node: ONode, raw: Raw, s: Session, ctxFor: (l: Raw) => ImportContext, byInd: Map<number, Raw>): ONode {
  let cur = node;
  const seen = new Set<Raw>([raw]);
  let p = typeof raw.parent === 'number' ? byInd.get(raw.parent) : undefined;
  if (raw.parent !== undefined && !p) s.warn('A layer whose parent is missing keeps only its own transform.');
  let depth = 0;
  while (p && !seen.has(p) && depth++ < LIMITS.depth) {
    seen.add(p);
    const pname = typeof p.nm === 'string' && p.nm ? p.nm : 'Parent';
    const { top, leaf } = transformGroups(p.ks, ctxFor(p), s.ids, `${pname} (parent)`, { withOpacity: false, autoOrient: p.ao === 1 });
    leaf.children!.push(cur);
    cur = top;
    p = typeof p.parent === 'number' ? byInd.get(p.parent) : undefined;
  }
  if (p && seen.has(p)) s.warn('A loop of parent layers was cut.');
  return cur;
}

/** Layer masks: the mask paths, under the same transforms as the layer, as one mask group. */
function layerMaskNode(
  raw: Raw,
  masks: Raw[],
  s: Session,
  ctx: ImportContext,
  ctxFor: (l: Raw) => ImportContext,
  byInd: Map<number, Raw>,
  name: string,
): ONode | undefined {
  const used = masks.filter((m) => m.mode !== 'n');
  if (used.length === 0) return undefined;
  const modes = new Set(used.map((m) => String(m.mode ?? 'a')));
  const subtractOnly = [...modes].every((m) => m === 's');
  if (modes.size > 1 || (!modes.has('a') && !subtractOnly)) s.warn('Layer masks that intersect or mix modes are imported as one added mask.');
  if (used.some((m) => firstNum(m.x) !== 0)) s.warn('Mask expansion is not imported.');

  const { top, leaf } = transformGroups(raw.ks, ctx, s.ids, `${name} mask`, { withOpacity: false });
  for (const m of used) {
    const a = readAnimated(m.pt, ctx, readPathValue, { nodes: [], closed: true });
    const path = isStatic(a) ? a.static : a.keys[0].value;
    if (path.nodes.length < 2) continue;
    const id = s.ids.next('shape');
    s.count.objects++;
    const asset: VectorAsset = { id: `${id}-asset`, kind: 'vector', name: 'Mask', shapeType: 'path', style: { fill: '#ffffff', stroke: 'none', strokeWidth: 0 }, path: { ...path, closed: true } };
    s.vectorAssets.push(asset);
    const obj = leafObject(id, typeof m.nm === 'string' && m.nm ? m.nm : 'Mask', asset.id, { anchorMode: 'fraction', anchorX: 0.5, anchorY: 0.5 });
    if (!isStatic(a)) {
      obj.shapeTrack = a.keys.map((k) => ({ time: k.time, path: { ...k.value, closed: true }, easing: k.ease && k.ease !== 'hold' ? k.ease[0] : 'linear' }));
      if (a.keys.some((k) => k.ease === 'hold')) s.warn('Hold keys on mask paths are imported as tweens.');
    }
    const op = readAnimated(m.o, ctx, (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined), 100);
    if (isStatic(op)) {
      if (op.static !== 100) setChannel(obj, 'opacity', op.static / 100);
    } else {
      setChannel(obj, 'opacity', op.keys.map((k) => ({ time: k.time, value: k.value / 100, easing: k.ease && k.ease !== 'hold' ? k.ease[0] : 'linear' })));
    }
    leaf.children!.push({ obj });
  }
  if (leaf.children!.length === 0) return undefined;
  const node = withParents(top, raw, s, ctxFor, byInd);
  node.obj.isMask = true;
  const inverted = used.length === 1 ? (used[0].inv === true) !== subtractOnly : subtractOnly;
  if (inverted) node.obj.maskInvert = true;
  return node;
}

function firstNum(v: unknown): number {
  if (isObj(v)) {
    const k = v.k;
    if (typeof k === 'number') return Number.isFinite(k) ? k : 0;
    if (Array.isArray(k) && isObj(k[0])) return num(numArray(k[0].s, 1)[0]);
    return num(numArray(k, 1)[0]);
  }
  return num(v);
}

/** Opacity keys that show a layer from `inS` to `outS` seconds (or undefined when it is shown
 *  for the whole animation). */
function windowTrack(inS: number, outS: number, duration: number): Keyframe[] | undefined {
  const keys: Keyframe[] = [];
  const k = (time: number, value: number): Keyframe => ({ time, value, easing: 'linear' });
  if (inS > 1e-9) keys.push(k(0, 0), k(Math.max(0, inS - HOLD_EPSILON), 0), k(inS, 1));
  if (outS < duration - 1e-9) {
    if (keys.length === 0) keys.push(k(0, 1));
    keys.push(k(Math.max(inS, outS - HOLD_EPSILON), 1), k(outS, 0));
  }
  if (keys.length === 0) return undefined;
  return keys.filter((key, i) => i === 0 || key.time > keys[i - 1].time);
}

function leafObject(id: string, name: string, assetId: string, extra: Partial<SceneObject> = {}): SceneObject {
  return {
    id, name, assetId, zOrder: 0, anchorMode: 'absolute', anchorX: 0, anchorY: 0,
    base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {}, ...extra,
  };
}

function solidNodes(raw: Raw, ctx: ShapeContext): ONode[] {
  const sw = num(raw.sw);
  const sh = num(raw.sh);
  if (!(sw > 0) || !(sh > 0)) return [];
  const color = typeof raw.sc === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(raw.sc) ? raw.sc.toLowerCase() : '#000000';
  const id = ctx.ids.next('shape');
  ctx.count.objects++;
  ctx.assets.push({ id: `${id}-asset`, kind: 'vector', name: 'Solid', shapeType: 'rect', style: { fill: color, stroke: 'none', strokeWidth: 0 } });
  return [{ obj: leafObject(id, 'Solid', `${id}-asset`, { anchorMode: 'fraction', anchorX: 0.5, anchorY: 0.5, shapeBase: { width: sw, height: sh } }) }];
}

/** A precomposition layer: an instance of a symbol holding the precomp's layers, timed by the
 *  layer's start time, stretch and time remap. */
function precompNodes(raw: Raw, s: Session, timing: CompTiming, ctx: ImportContext): ONode[] {
  const refId = typeof raw.refId === 'string' ? raw.refId : '';
  const symbolId = buildPrecomp(refId, s, timing.depth + 1);
  if (!symbolId) return [];
  const st = num(raw.st, 0);
  const sr = num(raw.sr, 1) > 0 ? num(raw.sr, 1) : 1;
  const start = (st - timing.ip) / s.fr;
  const obj = leafObject(s.ids.next('instance'), typeof raw.nm === 'string' && raw.nm ? raw.nm : 'Precomp', symbolId, {
    symbolTime: { startOffset: Math.max(0, start), loop: false, speed: 1 / sr, ...(start < 0 ? { phase: -start / sr } : {}) },
  });
  if (isObj(raw.tm)) {
    // Time remap: seconds of precomp time, keyed in layer time.
    const tm = readAnimated(raw.tm, ctx, (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined), 0);
    if (isStatic(tm)) {
      const v = Math.max(0, tm.static);
      obj.symbolTimeTrack = [{ time: 0, value: v, easing: 'linear' }, { time: Math.max(timing.duration, 1e-3), value: v, easing: 'linear' }];
    } else {
      obj.symbolTimeTrack = tm.keys.map((k) => ({ time: k.time, value: Math.max(0, k.value), easing: k.ease && k.ease !== 'hold' ? k.ease[0] : 'linear' }));
    }
  }
  s.count.objects++;
  return [{ obj }];
}

function buildPrecomp(refId: string, s: Session, depth: number): string | undefined {
  const existing = s.built.get(refId);
  if (existing) return existing;
  const asset = s.rawAssets.get(refId);
  if (!asset || !Array.isArray(asset.layers)) {
    s.warn('A precomposition whose asset is missing was left out.');
    return undefined;
  }
  if (s.building.has(refId) || depth > LIMITS.depth) {
    s.warn('Precompositions that contain themselves were cut.');
    return undefined;
  }
  s.building.add(refId);
  const layers = asset.layers as unknown[];
  let end = 0;
  for (const l of layers) if (isObj(l)) end = Math.max(end, num(l.op, 0));
  const duration = Math.max(1, end) / s.fr;
  const objects = buildComp(layers, s, { ip: 0, duration, depth });
  s.building.delete(refId);
  const id = s.ids.next('symbol');
  const symbol: SymbolAsset = {
    id,
    kind: 'symbol',
    name: typeof asset.nm === 'string' && asset.nm ? asset.nm : refId || 'Precomp',
    objects,
    width: Math.max(0, num(asset.w)),
    height: Math.max(0, num(asset.h)),
    duration,
  };
  s.assets.push(symbol);
  s.built.set(refId, id);
  return id;
}

/** An image layer: the image asset (embedded, or a file of a dotLottie archive) at its declared
 *  size. */
function imageNodes(raw: Raw, s: Session): ONode[] {
  const refId = typeof raw.refId === 'string' ? raw.refId : '';
  let assetId = s.built.get(refId);
  if (!assetId) {
    const a = s.rawAssets.get(refId);
    const img = a ? imageAsset(a, s) : undefined;
    if (!img) return [];
    if (!s.assets.some((x) => x.id === img.id)) s.assets.push(img);
    assetId = img.id;
    s.built.set(refId, assetId);
  }
  s.count.objects++;
  return [{ obj: leafObject(s.ids.next('image'), typeof raw.nm === 'string' && raw.nm ? raw.nm : 'Image', assetId) }];
}

function imageAsset(a: Raw, s: Session): ImageAsset | undefined {
  const p = typeof a.p === 'string' ? a.p : '';
  const name = typeof a.id === 'string' ? a.id : 'image';
  let bytes: Uint8Array | undefined;
  const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(p);
  if (m) {
    try {
      bytes = base64ToBytes(m[1].replace(/\s+/g, ''));
    } catch {
      bytes = undefined;
    }
  } else if (s.files) {
    const u = typeof a.u === 'string' ? a.u : '';
    bytes = s.files.get(`${u}${p}`.replace(/^\/+/, '')) ?? s.files.get(`images/${p}`) ?? s.files.get(`i/${p}`) ?? s.files.get(p);
  }
  if (!bytes) {
    s.warn('Images that link to files outside the animation were left out.');
    return undefined;
  }
  try {
    const img = importImage(name, bytes);
    const w = num(a.w);
    const h = num(a.h);
    // Lottie draws the image at the asset's declared size.
    return w > 0 && h > 0 ? { ...img, width: w, height: h } : img;
  } catch {
    s.warn('Images that are not PNG, JPEG, GIF or WebP (or over 10 MB) were left out.');
    return undefined;
  }
}

/** A text layer: its first text document as one Savig text object. */
function textNodes(raw: Raw, s: Session): ONode[] {
  const t = isObj(raw.t) ? raw.t : {};
  const docProp = isObj(t.d) ? t.d : {};
  const keys = Array.isArray(docProp.k) ? docProp.k : [];
  const first = isObj(keys[0]) && isObj(keys[0].s) ? keys[0].s : undefined;
  if (!first) return [];
  if (keys.length > 1) s.warn('Text that changes over time is imported as its first text.');
  if (Array.isArray(t.a) && t.a.length > 0) s.warn('Text animators are not imported.');
  if (isObj(t.p) && Object.keys(t.p).length > 0) s.warn('Text on a path is not imported from Lottie.');
  const text = typeof first.t === 'string' ? first.t : '';
  const lines = text.split(String.fromCharCode(3)).join('\r').split(/\r\n|\r|\n/); // ETX is After Effects' line break
  if (lines.length > 1) s.warn('Multi-line text is imported on one line.');
  const content = lines.join(' ').slice(0, 10_000);
  if (!content.trim()) return [];
  const size = Math.max(1, num(first.s, 48));
  const font = typeof first.f === 'string' ? first.f : '';
  const family = s.fonts.get(font) ?? (font || undefined);
  const fc = numArray(first.fc, 4);
  const j = num(first.j, 0);
  const id = s.ids.next('text');
  const asset: TextAsset = {
    id: `${id}-asset`, kind: 'text', name: content.slice(0, 40), content, fontSize: size,
    fill: colorToHex(fc.length >= 3 ? fc : [0, 0, 0]),
    ...(family ? { fontFamily: family } : {}),
    ...(j === 1 ? { textAnchor: 'end' as const } : j === 2 ? { textAnchor: 'middle' as const } : {}),
  };
  const sc = numArray(first.sc, 4);
  if (sc.length >= 3 && num(first.sw) > 0) {
    asset.stroke = colorToHex(sc);
    asset.strokeWidth = num(first.sw);
  }
  s.assets.push(asset);
  s.count.objects++;
  // Lottie puts the baseline at the layer origin; Savig text hangs from its top edge, which sits
  // about 0.8 em above the baseline in common fonts.
  return [{ obj: leafObject(id, typeof raw.nm === 'string' && raw.nm ? raw.nm : 'Text', asset.id, { base: { x: 0, y: -0.8 * size, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 } }) }];
}
