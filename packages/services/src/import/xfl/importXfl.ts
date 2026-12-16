// Animate document import (roadmap 18, spec 2026-12-16-fla-import-design): a CS5+ .fla (a zip) or
// an unpacked XFL folder as an editable Savig project. Clean-room, from the public description of
// the XFL format: DOMDocument.xml holds the stage and the main timeline, LIBRARY/*.xml one symbol
// each.
//
// Mapping: every Animate layer becomes a group (top first, like the Layers panel); a layer whose
// content changes over time becomes a frame-by-frame layer whose keys are the Animate keyframes;
// layer folders become groups holding their layers; a shape becomes one vector object per fill
// (holes as compound rings) and per stroke run; a symbol becomes a symbol asset and an instance
// an object pointing at it, with the instance matrix split into Savig's transform about the
// instance's transformation point. What has no Savig counterpart is left out and named once in
// `warnings`, like the SVG and Lottie imports.
import { unzipSync } from 'fflate';
import {
  KAPPA,
  createProject,
  pathBounds,
  type Asset,
  type BlendMode,
  type FrameKey,
  type PathData,
  type Project,
  type SceneObject,
  type SymbolAsset,
  type TextAlign,
  type TextAsset,
  type TextStyleRange,
  type VectorAsset,
  type VectorStyle,
} from '@savig/engine';
import { FlaImportError } from '../../errors';
import { flattenNodes, groupNode, type ONode } from '../lottie/build';
import { decodeEdges, fillLoops, segsToPath, strokeRuns, type EdgeRecord, type Seg } from './edges';
import { IDENTITY, apply, gradientForBox, hex, matToTransform, mul, readColor, readFill, readMatrix, type FillSpec, type Mat } from './geometry';
import { applyClassicTween, applyGroupTween, applyMotionGuide } from './tween';
import { bitmapAsset, readBitmapItem } from './bitmaps';
import { XmlError, child, children, num, parseXml, type XmlNode } from './xml';

export interface XflImportOptions {
  /** Project name; defaults to the document's file name or "Animate document". */
  name?: string;
  /** Prefix for every object and asset id (default "fla-"). */
  idPrefix?: string;
}

export interface XflImportResult {
  project: Project;
  /** Things the import could not carry over, once each. */
  warnings: string[];
}

/** Largest .fla accepted, uncompressed. */
export const MAX_FLA_BYTES = 256 * 1024 * 1024;
/** Most objects one import builds; the rest are left out with a warning. */
const MAX_OBJECTS = 20000;
/** Deepest symbol nesting followed. */
const MAX_SYMBOL_DEPTH = 32;
const MAX_SIDE = 16384;

export const FLA_FILE_PATTERN = /\.(fla|xfl)$/i;

/** True when `bytes` is a zip holding DOMDocument.xml (a CS5+ .fla). */
export function isFlaArchive(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  const names: string[] = [];
  try {
    unzipSync(bytes, { filter: (f) => (names.push(f.name), false) });
  } catch {
    return false;
  }
  return names.some((n) => /(^|\/)DOMDocument\.xml$/.test(n));
}

/** Import a .fla file (CS5 or later). Older binary .fla files are refused with a clear message. */
export function importFla(bytes: Uint8Array, opts: XflImportOptions = {}): XflImportResult {
  if (bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new FlaImportError('This .fla was saved by Flash CS4 or earlier. Open it in Animate, save it again, and import that file.');
  }
  let total = 0;
  let tooBig = false;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_FLA_BYTES) tooBig = true;
        return !tooBig && !f.name.endsWith('/');
      },
    });
  } catch {
    throw new FlaImportError('The .fla file is not a readable archive.');
  }
  if (tooBig) throw new FlaImportError(`The .fla file holds more than ${MAX_FLA_BYTES / (1024 * 1024)} MB.`);
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(entries)) files.set(name, data);
  return importXfl(files, opts);
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

interface Session {
  fps: number;
  files: Map<string, Uint8Array>;
  root: string;
  warn: (m: string) => void;
  next: (kind: string) => string;
  assets: Asset[];
  objects: number;
  /** Library item name -> DOMSymbolItem file path (from DOMDocument's <symbols>). */
  symbolFiles: Map<string, string>;
  /** Library item name -> built symbol asset id. */
  symbols: Map<string, string>;
  building: Set<string>;
  depth: number;
  /** Library name -> DOMBitmapItem. */
  bitmapItems: Map<string, XmlNode>;
  /** Library name -> image asset id (null when the picture could not be read). */
  bitmaps: Map<string, string | null>;
  /** Symbol asset id -> length in frames. */
  symbolFrames: Map<string, number>;
  /** The motion guide path of the layer being built (timeline space), if it is guided. */
  motionGuide?: PathData;
  /** Start (seconds, on the timeline being built) of the keyframe whose elements are being built. */
  keyTime: number;
}

/** Import an unpacked XFL document: `files` maps paths (inside the .fla or under the folder) to
 *  bytes. The document is the DOMDocument.xml nearest the top. */
export function importXfl(files: Map<string, Uint8Array>, opts: XflImportOptions = {}): XflImportResult {
  const normalized = new Map<string, Uint8Array>();
  for (const [k, v] of files) normalized.set(k.replace(/\\/g, '/').replace(/^\/+/, ''), v);
  const docPath = [...normalized.keys()]
    .filter((n) => /(^|\/)DOMDocument\.xml$/.test(n))
    .sort((a, b) => a.split('/').length - b.split('/').length)[0];
  if (!docPath) throw new FlaImportError('The file is not an Animate document (it has no DOMDocument.xml).');
  const root = docPath.slice(0, docPath.length - 'DOMDocument.xml'.length);
  const doc = readXml(normalized.get(docPath)!, 'DOMDocument.xml');
  if (doc.name !== 'DOMDocument') throw new FlaImportError('DOMDocument.xml is not an Animate document.');

  const warnings: string[] = [];
  const warn = (m: string) => {
    if (!warnings.includes(m)) warnings.push(m);
  };
  const prefix = opts.idPrefix ?? 'fla-';
  const counters = new Map<string, number>();
  const fps = Math.min(120, Math.max(1, num(doc, 'frameRate', 24)));
  const s: Session = {
    fps,
    files: normalized,
    root,
    warn,
    next: (kind) => {
      const n = (counters.get(kind) ?? 0) + 1;
      counters.set(kind, n);
      return `${prefix}${kind}-${n}`;
    },
    assets: [],
    objects: 0,
    symbolFiles: new Map(),
    symbols: new Map(),
    building: new Set(),
    depth: 0,
    symbolFrames: new Map(),
    bitmapItems: new Map(),
    bitmaps: new Map(),
    keyTime: 0,
  };
  for (const inc of children(child(doc, 'symbols'), 'Include')) {
    const href = inc.attrs.href;
    if (!href) continue;
    const path = `${root}LIBRARY/${href}`;
    // The item's name is inside the file; the href is the name plus ".xml" in practice.
    s.symbolFiles.set(href.replace(/\.xml$/i, ''), path);
  }

  for (const item of children(child(doc, 'media'), 'DOMBitmapItem')) if (item.attrs.name) s.bitmapItems.set(item.attrs.name, item);

  const timelines = children(child(doc, 'timelines'), 'DOMTimeline');
  if (timelines.length === 0) throw new FlaImportError('The Animate document has no timeline.');
  const scenes = timelines.map((tl) => ({ tl, built: buildTimeline(tl, s) }));
  if (child(doc, 'media')?.children.some((c) => c.name === 'DOMSoundItem')) warn('Sounds are not imported yet.');

  const width = Math.min(MAX_SIDE, Math.max(1, Math.round(num(doc, 'width', 550))));
  const height = Math.min(MAX_SIDE, Math.max(1, Math.round(num(doc, 'height', 400))));
  const sceneSeconds = (frames: number) => Math.max(1, frames) / fps;
  const project = createProject({
    name: opts.name ?? 'Animate document',
    width,
    height,
    fps,
    duration: scenes.reduce((sum, sc) => sum + sceneSeconds(sc.built.frames), 0),
    durationMode: 'manual',
    loop: true,
  });
  // Savig stages are transparent: a coloured Animate stage becomes a locked bottom layer.
  const background = hex(doc.attrs.backgroundColor, '#ffffff');
  for (const sc of scenes) {
    if (background === '#ffffff') break;
    const layer = groupNode(s.next('layer'), 'Background');
    layer.obj.locked = true;
    const path: PathData = { closed: true, nodes: [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => ({ anchor: { x, y } })) };
    layer.children = [vectorNode(s, 'Stage colour', path, [], { fill: background, stroke: 'none', strokeWidth: 0 }, 1)];
    sc.built.nodes.push(layer);
  }
  if (scenes.length === 1) return { project: { ...project, assets: s.assets, objects: flattenNodes(scenes[0].built.nodes).objects }, warnings };
  // Several Animate scenes play one after another, like Savig scenes.
  return {
    project: {
      ...project,
      assets: s.assets,
      objects: [],
      scenes: scenes.map((sc, i) => ({
        id: s.next('scene'),
        name: sc.tl.attrs.name || `Scene ${i + 1}`,
        objects: flattenNodes(sc.built.nodes).objects,
        duration: sceneSeconds(sc.built.frames),
      })),
    },
    warnings,
  };
}

function readXml(bytes: Uint8Array, what: string): XmlNode {
  try {
    return parseXml(new TextDecoder().decode(bytes));
  } catch (e) {
    throw new FlaImportError(`${what} is not readable XML${e instanceof XmlError ? `: ${e.message}` : ''}.`);
  }
}

// ---------------------------------------------------------------------------------------------
// Timelines and layers

interface TimelineResult {
  /** Layers as nodes, top first. */
  nodes: ONode[];
  /** Length in frames. */
  frames: number;
  box: Box | null;
}

function frameEnd(f: XmlNode): number {
  return num(f, 'index', 0) + Math.max(1, num(f, 'duration', 1));
}

function buildTimeline(tl: XmlNode, s: Session): TimelineResult {
  const layers = children(child(tl, 'layers'), 'DOMLayer');
  const frames = layers.reduce((m, l) => Math.max(m, ...children(child(l, 'frames'), 'DOMFrame').map(frameEnd), 0), 0);
  const nodes: ONode[] = [];
  const byIndex = new Map<number, ONode>();
  /** The list each layer went into (a folder's children or the timeline's). */
  const listOf = new Map<number, ONode[]>();
  const box = new BoxAcc();
  layers.forEach((layer, index) => {
    const parentIndex = layer.attrs.parentLayerIndex !== undefined ? num(layer, 'parentLayerIndex', -1) : -1;
    const parentLayer = layers[parentIndex];
    s.motionGuide = parentLayer?.attrs.layerType === 'guide' ? guidePath(parentLayer) : undefined;
    const node = buildLayer(layer, s, frames, box);
    s.motionGuide = undefined;
    if (!node) return;
    byIndex.set(index, node);
    const parent = byIndex.get(parentIndex);
    // Only folders hold layers. A masked layer names its mask and a guided layer its motion guide
    // as parent too: those go beside that layer, in the same list.
    let list = nodes;
    if (parent && parentLayer?.attrs.layerType === 'folder') list = parent.children ?? nodes;
    else if (parent) list = listOf.get(parentIndex) ?? nodes;
    list.push(node);
    listOf.set(index, list);
    if (parent && parentLayer?.attrs.layerType === 'mask' && !node.obj.isMask) node.obj.maskedBy = parent.obj.id;
  });
  return { nodes, frames, box: box.get() };
}

/** A guide layer's path: the longest stroke in its first keyframe, in timeline space. */
function guidePath(layer: XmlNode): PathData | undefined {
  const first = children(child(layer, 'frames'), 'DOMFrame')[0];
  let best: Seg[] | undefined;
  let bestLen = 0;
  for (const shape of children(child(first, 'elements'), 'DOMShape')) {
    const m = readMatrix(shape);
    const edges: EdgeRecord[] = children(child(shape, 'edges'), 'Edge')
      .filter((e) => e.attrs.edges)
      .map((e) => ({ fill0: 0, fill1: 0, stroke: num(e, 'strokeStyle', 0) || 1, runs: decodeEdges(e.attrs.edges!).map((run) => run.map((sg) => transformSeg(m, sg))) }));
    for (const runs of strokeRuns(edges).values()) {
      for (const run of runs) {
        const len = run.reduce((sum, sg) => sum + Math.hypot(sg.x1 - sg.x0, sg.y1 - sg.y0), 0);
        if (len > bestLen) {
          bestLen = len;
          best = run;
        }
      }
    }
  }
  return best ? segsToPath(best, false) : undefined;
}

function buildLayer(layer: XmlNode, s: Session, timelineFrames: number, box: BoxAcc): ONode | undefined {
  const name = layer.attrs.name || 'Layer';
  const type = layer.attrs.layerType ?? 'normal';
  const node = groupNode(s.next('layer'), name);
  // A layer hidden in Animate stays hidden (it can be shown from the Layers panel).
  if (layer.attrs.visible === 'false') node.obj.hidden = true;
  if (type === 'folder') return node;
  if (type === 'guide') node.obj.guide = true;
  if (type === 'mask') node.obj.isMask = true;
  if (type === 'camera') {
    s.warn('The Animate camera layer was left out.');
    return undefined;
  }
  const frames = children(child(layer, 'frames'), 'DOMFrame').sort((a, b) => num(a, 'index', 0) - num(b, 'index', 0));
  if (frames.length === 0) return node;
  for (const f of frames) {
    if (f.attrs.tweenType === 'shape') s.warn('Shape tweens are imported as their keyframes.');
    if (f.attrs.tweenType === 'motion object') s.warn('Motion tweens (the newer kind) are imported as their keyframes.');
    if (f.attrs.soundName) s.warn('Sounds are not imported yet.');
    if (child(f, 'Actionscript') || child(f, 'actionscript')) s.warn('ActionScript was left out.');
  }
  // One keyframe that lasts the whole timeline: a plain layer group.
  if (frames.length === 1 && num(frames[0], 'index', 0) === 0 && frameEnd(frames[0]) >= timelineFrames) {
    s.keyTime = 0;
    node.children = buildElements(children(child(frames[0], 'elements')), s, IDENTITY, box);
    return node;
  }
  // Content that changes over time: a frame-by-frame layer, one key per Animate keyframe.
  const keys: FrameKey[] = [];
  const kids: ONode[] = [];
  for (let fi = 0; fi < frames.length; fi++) {
    const f = frames[fi];
    const id = s.next('key');
    const key: FrameKey = { id, time: num(f, 'index', 0) / s.fps };
    if (f.attrs.name && f.attrs.labelType !== 'comment') key.label = f.attrs.name;
    keys.push(key);
    s.keyTime = key.time;
    // Elements of one key, top first; every one names its key.
    const els = children(child(f, 'elements'));
    const built = buildElements(els, s, IDENTITY, box);
    for (const n of built) {
      n.obj.frameKeyId = id;
      kids.push(n);
    }
    const next = frames[fi + 1];
    if (f.attrs.tweenType === 'motion' && next) {
      const nextEls = children(child(next, 'elements'));
      const end = nextEls.find((e) => e.name === 'DOMSymbolInstance' && e.attrs.libraryItemName === els[0]?.attrs.libraryItemName);
      const t1 = num(next, 'index', 0) / s.fps;
      if (els.length === 1 && els[0].name === 'DOMSymbolInstance' && built.length === 1 && end) {
        applyClassicTween(built[0].obj, f, els[0], end, key.time, t1, s.fps);
        if (s.motionGuide) applyMotionGuide(built[0].obj, f, s.motionGuide, key.time, t1, s.fps);
      } else if (els.length === 1 && els[0].name === 'DOMGroup' && built.length === 1 && nextEls.length === 1 && nextEls[0].name === 'DOMGroup') {
        const a = measureBox(els, s);
        const b = measureBox(nextEls, s);
        if (a && b) {
          // Members sit in timeline space, so the group moves by the change between the keys:
          // from the group matrices when both have one, else from the members' boxes.
          const ma = child(els[0], 'matrix') ? readMatrix(els[0]) : undefined;
          const mb = child(nextEls[0], 'matrix') ? readMatrix(nextEls[0]) : undefined;
          const delta = ma && mb ? mul(mb, invert(ma)) : { a: 1, b: 0, c: 0, d: 1, tx: b.minX - a.minX, ty: b.minY - a.minY };
          applyGroupTween(built[0].obj, f, delta, { x: (a.minX + a.maxX) / 2, y: (a.minY + a.maxY) / 2 }, key.time, t1, s.fps);
        }
      } else if (els.length > 0) {
        s.warn('A classic tween of anything but one symbol instance is imported as its keyframes.');
      }
    }
  }
  node.obj.frames = { keys, end: frameEnd(frames[frames.length - 1]) / s.fps };
  // Keys draw in key order: earlier keys' objects sit under later ones (only one shows at a time).
  node.children = kids.reverse();
  return node;
}

// ---------------------------------------------------------------------------------------------
// Elements

/** Build elements listed BOTTOM first (Animate's order) as nodes listed top first. */
function buildElements(list: XmlNode[], s: Session, parent: Mat, box: BoxAcc): ONode[] {
  const out: ONode[] = [];
  for (const el of list) {
    if (s.objects >= MAX_OBJECTS) {
      s.warn(`The document has more than ${MAX_OBJECTS} objects; the rest were left out.`);
      break;
    }
    const built = buildElement(el, s, parent, box);
    out.unshift(...built);
  }
  return out;
}

function buildElement(el: XmlNode, s: Session, parent: Mat, box: BoxAcc): ONode[] {
  switch (el.name) {
    case 'DOMShape':
      return buildShape(el, s, mul(parent, readMatrix(el)), box);
    case 'DOMGroup': {
      const members = buildElements(children(child(el, 'members')), s, parent, box);
      if (members.length === 0) return [];
      const g = groupNode(s.next('group'), 'Group');
      g.children = members;
      s.objects++;
      return [g];
    }
    case 'DOMSymbolInstance':
      return buildInstance(el, s, mul(parent, readMatrix(el)), box);
    case 'DOMStaticText':
    case 'DOMDynamicText':
    case 'DOMInputText':
      return buildText(el, s, mul(parent, readMatrix(el)), box);
    case 'DOMRectangleObject':
    case 'DOMOvalObject':
      return buildPrimitive(el, s, mul(parent, readMatrix(el)), box);
    case 'DOMBitmapInstance':
      return buildBitmap(el, s, mul(parent, readMatrix(el)), box);
    case 'DOMTLFText':
      s.warn('TLF text was left out.');
      return [];
    default:
      s.warn(`${el.name.replace(/^DOM/, '')} elements were left out.`);
      return [];
  }
}

/** The box elements would cover, measured on a scratch copy of the session (nothing is kept). */
function measureBox(els: XmlNode[], s: Session): Box | null {
  const scratch: Session = {
    ...s,
    assets: [],
    warn: () => {},
    symbols: new Map(s.symbols),
    symbolFrames: new Map(s.symbolFrames),
    bitmaps: new Map(s.bitmaps),
    building: new Set(s.building),
  };
  const box = new BoxAcc();
  buildElements(els, scratch, IDENTITY, box);
  return box.get();
}

function invert(m: Mat): Mat {
  const det = m.a * m.d - m.b * m.c || 1e-12;
  return { a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det, tx: (m.c * m.ty - m.d * m.tx) / det, ty: (m.b * m.tx - m.a * m.ty) / det };
}

class BoxAcc {
  private b: Box | null = null;
  add(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!this.b) this.b = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      this.b.minX = Math.min(this.b.minX, x);
      this.b.minY = Math.min(this.b.minY, y);
      this.b.maxX = Math.max(this.b.maxX, x);
      this.b.maxY = Math.max(this.b.maxY, y);
    }
  }
  get(): Box | null {
    return this.b;
  }
}

const transformSeg = (m: Mat, sg: Seg): Seg => {
  const p0 = apply(m, sg.x0, sg.y0);
  const p1 = apply(m, sg.x1, sg.y1);
  const out: Seg = { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y };
  if (sg.cx !== undefined && sg.cy !== undefined) {
    const c = apply(m, sg.cx, sg.cy);
    out.cx = c.x;
    out.cy = c.y;
  }
  return out;
};

function leaf(id: string, name: string, assetId: string, extra: Partial<SceneObject> = {}): ONode {
  return {
    obj: {
      id,
      name,
      assetId,
      zOrder: 0,
      anchorMode: 'fraction',
      anchorX: 0.5,
      anchorY: 0.5,
      base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
      tracks: {},
      ...extra,
    },
  };
}

function boxOfPaths(paths: PathData[]): Box {
  let b: Box | null = null;
  for (const p of paths) {
    const r = pathBounds(p);
    if (!b) b = { minX: r.x, minY: r.y, maxX: r.x + r.width, maxY: r.y + r.height };
    else {
      b.minX = Math.min(b.minX, r.x);
      b.minY = Math.min(b.minY, r.y);
      b.maxX = Math.max(b.maxX, r.x + r.width);
      b.maxY = Math.max(b.maxY, r.y + r.height);
    }
  }
  return b ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

/** Paint a vector style's fill (or stroke) from an Animate paint; returns the opacity it needs. */
function paint(style: VectorStyle, which: 'fill' | 'stroke', f: FillSpec, paths: PathData[], s: Session): number {
  if (f.kind === 'solid') {
    style[which] = f.color;
    return f.alpha;
  }
  if (f.kind === 'gradient') {
    if (f.spread) s.warn('Repeating and reflected gradients are imported padded.');
    style[which] = f.stops[0].color;
    const g = gradientForBox(f, boxOfPaths(paths));
    if (which === 'fill') style.fillGradient = g;
    else style.strokeGradient = g;
    return 1;
  }
  if (f.kind === 'bitmap' && which === 'fill') {
    if (f.clipped) s.warn('Clipped bitmap fills are imported tiled.');
    const imageId = bitmapId(f.bitmapPath, s);
    if (imageId) {
      // The fill matrix maps the picture (20 units a pixel) into the shape.
      const m = f.matrix;
      const sx = Math.hypot(m.a, m.b) / 20;
      const sy = (m.a * m.d - m.b * m.c) / 20 / Math.max(1e-9, Math.hypot(m.a, m.b));
      if (Math.abs(sx - sy) > 1e-3 * Math.max(1, Math.abs(sx))) s.warn('Stretched or skewed bitmap fills are imported evenly scaled.');
      style.fill = '#cccccc';
      style.fillBitmap = { imageId, x: r3(m.tx), y: r3(m.ty), rotation: r3((Math.atan2(m.b, m.a) * 180) / Math.PI), scale: r3(sx) };
      for (const k of ['x', 'y', 'rotation'] as const) if (style.fillBitmap[k] === 0) delete style.fillBitmap[k];
      if (style.fillBitmap.scale === 1) delete style.fillBitmap.scale;
      return 1;
    }
  } else if (f.kind === 'bitmap') s.warn('Bitmap strokes are imported grey.');
  style[which] = which === 'fill' ? '#cccccc' : 'none';
  return 1;
}

function vectorNode(s: Session, name: string, path: PathData, rings: PathData[], style: VectorStyle, opacity: number): ONode {
  const id = s.next('shape');
  const asset: VectorAsset = { id: `${id}-asset`, kind: 'vector', name, shapeType: 'path', style, path };
  if (rings.length > 0) asset.compoundRings = rings;
  s.assets.push(asset);
  s.objects++;
  const n = leaf(id, name, asset.id);
  if (opacity < 1) n.obj.base.opacity = Math.round(opacity * 1000) / 1000;
  return n;
}

function readStrokeStyle(stroke: XmlNode | undefined, s: Session): { width: number; style: Partial<VectorStyle>; fill: FillSpec } | undefined {
  const st = stroke?.children[0];
  if (!st) return undefined;
  if (st.name !== 'SolidStroke') s.warn('Dashed, dotted and artistic strokes are imported as solid strokes.');
  const caps = st.attrs.caps;
  const joints = st.attrs.joints;
  const style: Partial<VectorStyle> = {
    strokeLinecap: caps === 'none' ? 'butt' : caps === 'square' ? 'square' : 'round',
    strokeLinejoin: joints === 'bevel' ? 'bevel' : joints === 'miter' ? 'miter' : 'round',
  };
  if (child(st, 'VariablePointWidth') || st.attrs.variablePointWidth) s.warn('Variable-width strokes are imported at one width.');
  return { width: Math.max(0.05, num(st, 'weight', 1)), style, fill: readFill(child(st, 'fill')) };
}

function buildShape(el: XmlNode, s: Session, m: Mat, box: BoxAcc): ONode[] {
  const fills = new Map<number, FillSpec>();
  for (const fs of children(child(el, 'fills'), 'FillStyle')) fills.set(num(fs, 'index', 0), readFill(fs));
  const strokes = new Map<number, XmlNode>();
  for (const ss of children(child(el, 'strokes'), 'StrokeStyle')) strokes.set(num(ss, 'index', 0), ss);
  const edges: EdgeRecord[] = [];
  for (const e of children(child(el, 'edges'), 'Edge')) {
    const src = e.attrs.edges;
    if (!src) continue;
    const runs = decodeEdges(src).map((run) => run.map((sg) => transformSeg(m, sg)));
    for (const run of runs) for (const sg of run) {
      box.add(sg.x0, sg.y0);
      box.add(sg.x1, sg.y1);
    }
    edges.push({ fill0: num(e, 'fillStyle0', 0), fill1: num(e, 'fillStyle1', 0), stroke: num(e, 'strokeStyle', 0), runs });
  }
  const out: ONode[] = [];
  // Fills under strokes: the list is top first, so strokes go in first.
  for (const [index, runs] of strokeRuns(edges)) {
    const st = readStrokeStyle(strokes.get(index), s);
    if (!st) continue;
    for (const run of runs) {
      const closed = run.length > 1 && Math.hypot(run[0].x0 - run[run.length - 1].x1, run[0].y0 - run[run.length - 1].y1) < 0.05;
      const path = segsToPath(run, closed);
      const style: VectorStyle = { fill: 'none', stroke: 'none', strokeWidth: st.width, ...st.style };
      const opacity = paint(style, 'stroke', st.fill, [path], s);
      out.push(vectorNode(s, 'Stroke', path, [], style, opacity));
    }
  }
  const loops = fillLoops(edges);
  for (const index of [...loops.keys()].sort((a, b) => b - a)) {
    const f = fills.get(index);
    if (!f || f.kind === 'none') continue;
    const paths = (loops.get(index) ?? []).filter((l) => l.length > 0).map((l) => segsToPath(l, true));
    if (paths.length === 0) continue;
    const style: VectorStyle = { fill: 'none', stroke: 'none', strokeWidth: 0 };
    const opacity = paint(style, 'fill', f, paths, s);
    out.push(vectorNode(s, 'Fill', paths[0], paths.slice(1), style, opacity));
  }
  if (out.length <= 1) return out;
  const g = groupNode(s.next('group'), 'Shape');
  g.children = out;
  return [g];
}

function buildPrimitive(el: XmlNode, s: Session, m: Mat, box: BoxAcc): ONode[] {
  const x = num(el, 'x', 0);
  const y = num(el, 'y', 0);
  const w = num(el, 'objectWidth', 0);
  const h = num(el, 'objectHeight', 0);
  if (!(w > 0) || !(h > 0)) return [];
  const pt = (px: number, py: number) => apply(m, px, py);
  let path: PathData;
  if (el.name === 'DOMRectangleObject') {
    path = rectPath(el, x, y, w, h, m);
  } else {
    if (num(el, 'startAngle', 0) || num(el, 'endAngle', 0) || num(el, 'innerRadius', 0)) s.warn('Oval start/end angles and inner radius are imported as full ovals.');
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w / 2;
    const ry = h / 2;
    const k = KAPPA;
    // Four cubic quarter arcs; handles are offsets transformed by the linear part only.
    const lin = (dx: number, dy: number) => r3p({ x: m.a * dx + m.c * dy, y: m.b * dx + m.d * dy });
    path = {
      closed: true,
      nodes: [
        { anchor: r3p(pt(cx + rx, cy)), in: lin(0, -k * ry), out: lin(0, k * ry) },
        { anchor: r3p(pt(cx, cy + ry)), in: lin(k * rx, 0), out: lin(-k * rx, 0) },
        { anchor: r3p(pt(cx - rx, cy)), in: lin(0, k * ry), out: lin(0, -k * ry) },
        { anchor: r3p(pt(cx, cy - ry)), in: lin(-k * rx, 0), out: lin(k * rx, 0) },
      ],
    };
  }
  for (const n of path.nodes) box.add(n.anchor.x, n.anchor.y);
  const style: VectorStyle = { fill: 'none', stroke: 'none', strokeWidth: 0 };
  let opacity = 1;
  const fill = readFill(child(child(el, 'fill'), 'FillStyle') ?? child(el, 'fill'));
  if (fill.kind !== 'none') opacity = paint(style, 'fill', fill, [path], s);
  const st = readStrokeStyle(child(child(el, 'stroke'), 'StrokeStyle') ?? child(el, 'stroke'), s);
  if (st) {
    Object.assign(style, st.style);
    style.strokeWidth = st.width;
    paint(style, 'stroke', st.fill, [path], s);
  }
  return [vectorNode(s, el.name === 'DOMRectangleObject' ? 'Rectangle' : 'Oval', path, [], style, opacity)];
}

/** A rectangle primitive's outline, rounding each corner by its radius (a locked set of corners
 *  writes only topLeftRadius). Corners run clockwise from the top left. */
function rectPath(el: XmlNode, x: number, y: number, w: number, h: number, m: Mat): PathData {
  const tl = num(el, 'topLeftRadius', 0);
  const radii = [tl, num(el, 'topRightRadius', tl), num(el, 'bottomRightRadius', tl), num(el, 'bottomLeftRadius', tl)].map((r) =>
    Math.max(0, Math.min(Math.abs(r), w / 2, h / 2)),
  );
  const pt = (px: number, py: number) => r3p(apply(m, px, py));
  const lin = (dx: number, dy: number) => r3p({ x: m.a * dx + m.c * dy, y: m.b * dx + m.d * dy });
  const corners = [
    { cx: x, cy: y, inDir: [0, 1], outDir: [1, 0] },
    { cx: x + w, cy: y, inDir: [-1, 0], outDir: [0, 1] },
    { cx: x + w, cy: y + h, inDir: [0, -1], outDir: [-1, 0] },
    { cx: x, cy: y + h, inDir: [1, 0], outDir: [0, -1] },
  ];
  const nodes: PathData['nodes'] = [];
  corners.forEach((c, i) => {
    const r = radii[i];
    if (r <= 0) {
      nodes.push({ anchor: pt(c.cx, c.cy) });
      return;
    }
    // Arrive along the incoming edge r before the corner, leave r after it along the outgoing one.
    const ax = c.cx + c.inDir[0] * r;
    const ay = c.cy + c.inDir[1] * r;
    const bx = c.cx + c.outDir[0] * r;
    const by = c.cy + c.outDir[1] * r;
    const k = KAPPA * r;
    nodes.push({ anchor: pt(ax, ay), out: lin(-c.inDir[0] * k, -c.inDir[1] * k) });
    nodes.push({ anchor: pt(bx, by), in: lin(-c.outDir[0] * k, -c.outDir[1] * k) });
  });
  return { closed: true, nodes };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0;
const r3p = (p: { x: number; y: number }) => ({ x: r3(p.x), y: r3(p.y) });

/** The image asset for a library bitmap, built on first use. */
function bitmapId(name: string, s: Session): string | undefined {
  const done = s.bitmaps.get(name);
  if (done !== undefined) return done ?? undefined;
  const item = s.bitmapItems.get(name);
  const src = item ? readBitmapItem(item, s.root, s.files) : `The library bitmap "${name}" is missing from the file.`;
  if (typeof src === 'string' || !item) {
    s.warn(typeof src === 'string' ? src : 'A bitmap was left out.');
    s.bitmaps.set(name, null);
    return undefined;
  }
  const id = s.next('image');
  s.assets.push(bitmapAsset(id, name.split('/').pop() || name, src, item));
  s.bitmaps.set(name, id);
  return id;
}

function buildBitmap(el: XmlNode, s: Session, m: Mat, box: BoxAcc): ONode[] {
  const name = el.attrs.libraryItemName;
  const assetId = name ? bitmapId(name, s) : undefined;
  if (!assetId) return [];
  const id = s.next('bitmap');
  s.objects++;
  box.add(m.tx, m.ty);
  return [{ obj: { id, name: el.attrs.name || name!.split('/').pop() || 'Bitmap', assetId, zOrder: 0, anchorX: 0, anchorY: 0, base: matToTransform(m, 0, 0), tracks: {} } }];
}

const BLEND: Record<string, BlendMode> = {
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  hardlight: 'hard-light',
  difference: 'difference',
};

function buildInstance(el: XmlNode, s: Session, m: Mat, box: BoxAcc): ONode[] {
  const itemName = el.attrs.libraryItemName;
  if (!itemName) return [];
  const assetId = symbolAsset(itemName, s);
  if (!assetId) return [];
  const tp = child(child(el, 'transformationPoint'), 'Point');
  const ax = num(tp, 'x', 0);
  const ay = num(tp, 'y', 0);
  const base = matToTransform(m, ax, ay);
  const color = readColor(el);
  base.opacity = Math.round(color.opacity * 1000) / 1000;
  const id = s.next('instance');
  const obj: SceneObject = {
    id,
    name: el.attrs.name || itemName.split('/').pop() || 'Instance',
    assetId,
    zOrder: 0,
    anchorX: ax,
    anchorY: ay,
    base,
    tracks: {},
  };
  if (color.transform) obj.filters = [{ id: `${id}-color`, kind: 'colorTransform', params: color.transform }];
  const blend = el.attrs.blendMode;
  if (blend && blend !== 'normal') {
    if (BLEND[blend]) obj.blendMode = BLEND[blend];
    else s.warn(`The ${blend} blend mode was left out.`);
  }
  if (child(el, 'filters')?.children.length) s.warn('Instance filters are not imported yet.');
  applyInstanceTiming(obj, el, s.symbolFrames.get(assetId) ?? 1, s);
  const p = apply(m, ax, ay);
  box.add(p.x, p.y);
  s.objects++;
  return [{ obj }];
}

/** Animate plays a graphic symbol in step with its parent from `firstFrame`, looping, once or
 *  frozen; a movie clip loops on its own from when it appears; a button shows its Up frame. */
function applyInstanceTiming(obj: SceneObject, el: XmlNode, frames: number, s: Session): void {
  const type = el.attrs.symbolType;
  if (type === 'button') {
    obj.freezeFirstFrame = true;
    return;
  }
  if (frames <= 1) return;
  const first = type === 'graphic' ? Math.max(0, Math.min(frames - 1, Math.round(num(el, 'firstFrame', 0)))) : 0;
  const loop = type === 'graphic' ? el.attrs.loop ?? 'loop' : 'loop';
  if (loop === 'single frame') {
    if (first === 0) obj.freezeFirstFrame = true;
    else obj.symbolTimeTrack = [{ time: 0, value: first / s.fps, easing: 'linear' }];
    return;
  }
  if (/reverse/.test(loop)) s.warn('Reversed graphic symbol playback is imported playing forward.');
  obj.symbolTime = {
    startOffset: s.keyTime,
    loop: !/play once/.test(loop),
    speed: 1,
    ...(first > 0 ? { phase: first / s.fps } : {}),
  };
}

/** The symbol asset for a library item, built on first use. */
function symbolAsset(itemName: string, s: Session): string | undefined {
  if (s.building.has(itemName) || s.depth >= MAX_SYMBOL_DEPTH) {
    s.warn('A symbol that contains itself was left out.');
    return undefined;
  }
  const done = s.symbols.get(itemName);
  if (done) return done;
  const path = s.symbolFiles.get(itemName) ?? findSymbolFile(itemName, s);
  const bytes = path ? s.files.get(path) : undefined;
  if (!bytes) {
    s.warn(`The library item "${itemName}" is missing from the file.`);
    return undefined;
  }
  const item = readXml(bytes, itemName);
  if (item.name !== 'DOMSymbolItem') {
    s.warn(`The library item "${itemName}" is not a symbol.`);
    return undefined;
  }
  const tl = child(child(item, 'timeline'), 'DOMTimeline');
  const id = s.next('symbol');
  s.symbols.set(itemName, id);
  s.building.add(itemName);
  s.depth++;
  const outer = { keyTime: s.keyTime, motionGuide: s.motionGuide };
  const built = tl ? buildTimeline(tl, s) : { nodes: [], frames: 1, box: null };
  s.keyTime = outer.keyTime;
  s.motionGuide = outer.motionGuide;
  s.depth--;
  s.building.delete(itemName);
  if (item.attrs.symbolType === 'button') s.warn('Button symbols are imported as movie clips for now.');
  const box = built.box;
  const asset: SymbolAsset = {
    id,
    kind: 'symbol',
    name: itemName.split('/').pop() || itemName,
    objects: flattenNodes(built.nodes).objects,
    width: box ? Math.max(1, Math.round(box.maxX - box.minX)) : 100,
    height: box ? Math.max(1, Math.round(box.maxY - box.minY)) : 100,
    duration: built.frames > 1 ? built.frames / s.fps : 0,
  };
  const grid = ['scaleGridLeft', 'scaleGridRight', 'scaleGridTop', 'scaleGridBottom'].map((k) => num(item, k, NaN));
  if (grid.some(Number.isFinite)) {
    const [gl, gr, gt, gb] = grid;
    if (box && [gl, gr, gt, gb].every(Number.isFinite) && gl < gr && gt < gb) {
      asset.scale9 = {
        left: Math.max(0, gl - box.minX),
        right: Math.max(0, box.maxX - gr),
        top: Math.max(0, gt - box.minY),
        bottom: Math.max(0, box.maxY - gb),
        x: box.minX,
        y: box.minY,
        width: box.maxX - box.minX,
        height: box.maxY - box.minY,
      };
    } else s.warn('A 9-slice grid with missing or crossed guides was left out.');
  }
  s.symbolFrames.set(id, built.frames);
  s.assets.push(asset);
  return id;
}

/** A symbol not listed in <symbols>: look for LIBRARY/<name>.xml. */
function findSymbolFile(itemName: string, s: Session): string | undefined {
  const want = `${s.root}LIBRARY/${itemName}.xml`.toLowerCase();
  for (const k of s.files.keys()) if (k.toLowerCase() === want) return k;
  return undefined;
}

const ALIGN: Record<string, TextAlign> = { left: 'left', center: 'center', right: 'right', justify: 'justify' };

function buildText(el: XmlNode, s: Session, m: Mat, box: BoxAcc): ONode[] {
  const runs = children(child(el, 'textRuns'), 'DOMTextRun');
  let content = '';
  const spans: { start: number; end: number; attrs: XmlNode | undefined }[] = [];
  for (const run of runs) {
    const chars = (child(run, 'characters')?.text ?? '').replace(/\r\n?/g, '\n');
    const start = [...content].length;
    content += chars;
    spans.push({ start, end: [...content].length, attrs: child(child(run, 'textAttrs'), 'DOMTextAttrs') });
  }
  if (!content) return [];
  const first = spans[0].attrs;
  const face = (a: XmlNode | undefined) => a?.attrs.face;
  const family = (f: string | undefined) => (f ? f.replace(/[-,]?(Bold|Italic|Oblique|Regular|MT|PSMT)+$/gi, '').replace(/-$/, '') || f : undefined);
  const isBold = (f: string | undefined) => !!f && /bold/i.test(f);
  const isItalic = (f: string | undefined) => !!f && /(italic|oblique)/i.test(f);
  const size = num(first, 'size', 12);
  const id = s.next('text');
  const asset: TextAsset = {
    id: `${id}-asset`,
    kind: 'text',
    name: content.slice(0, 40),
    content,
    fontSize: size,
    fill: hex(first?.attrs.fillColor),
  };
  const fam = family(face(first));
  if (fam) asset.fontFamily = fam;
  if (isBold(face(first))) asset.bold = true;
  if (isItalic(face(first))) asset.italic = true;
  const align = ALIGN[first?.attrs.alignment ?? 'left'];
  if (align && align !== 'left') asset.align = align;
  const ls = num(first, 'letterSpacing', 0);
  if (ls) asset.letterSpacing = ls;
  const fixedWidth = el.attrs.autoExpand !== 'true' && num(el, 'width', 0) > 0;
  if (fixedWidth) asset.width = num(el, 'width', 0);
  if (!fixedWidth && content.includes('\n') === false && align && align !== 'left') {
    // A one-line auto-width field aligns about its own box; Savig aligns about its origin.
    asset.width = num(el, 'width', 0) || undefined;
    if (!asset.width) delete asset.width;
  }
  const styles: TextStyleRange[] = [];
  for (const sp of spans.slice(1)) {
    const a = sp.attrs;
    if (!a || sp.end <= sp.start) continue;
    const r: TextStyleRange = { start: sp.start, end: sp.end };
    const sz = num(a, 'size', size);
    if (sz !== size) r.fontSize = sz;
    const fc = hex(a.attrs.fillColor);
    if (fc !== asset.fill) r.fill = fc;
    const f = face(a);
    if (family(f) !== fam && family(f)) r.fontFamily = family(f);
    if (isBold(f) !== !!asset.bold) r.bold = isBold(f);
    if (isItalic(f) !== !!asset.italic) r.italic = isItalic(f);
    if (Object.keys(r).length > 2) styles.push(r);
  }
  if (styles.length) asset.styles = styles;
  if (el.name === 'DOMDynamicText') asset.field = { kind: 'dynamic' };
  if (el.name === 'DOMInputText') {
    asset.field = { kind: 'input', variable: el.attrs.variableName || el.attrs.name || `input${s.objects}` };
    const max = num(el, 'maxCharacters', 0);
    if (max > 0) asset.field.maxChars = max;
  }
  s.assets.push(asset);
  s.objects++;
  // Animate's text box has a 2 px gutter; `left` moves the box inside the element.
  const left = num(el, 'left', 0) + 2;
  const base = matToTransform(mul(m, { a: 1, b: 0, c: 0, d: 1, tx: left, ty: 2 }), 0, 0);
  const p = apply(m, left, 2);
  box.add(p.x, p.y);
  return [{ obj: { id, name: el.attrs.name || 'Text', assetId: asset.id, zOrder: 0, anchorX: 0, anchorY: 0, base, tracks: {} } }];
}
