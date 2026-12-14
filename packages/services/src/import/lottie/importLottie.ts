// Lottie import (roadmap 16, spec 2026-12-14-lottie-import): a Lottie (bodymovin) JSON animation
// as an editable Savig project.
//
// Approach: TRANSLATED, not sampled (the opposite of the Lottie export). Each layer becomes a group
// carrying the layer's transform as keyframe tracks with the file's own eases, and each shape inside
// becomes a vector object, so the result edits like hand-made work. A curved position becomes a
// motion path; a hold key becomes a pair of keys; a layer's in and out points become opacity holds.
// What has no Savig counterpart is left out and named once in `warnings`, like the SVG import.
import { createProject, type Keyframe, type Project, type VectorAsset } from '@savig/engine';
import { LottieImportError } from '../../errors';
import { flattenNodes, groupNode, pushDownOpacity, scaleChannel, setChannel, transformGroups, type IdSource, type ONode } from './build';
import { HOLD_EPSILON, LIMITS, isObj, num, type Channel, type ImportContext } from './props';
import { buildShapeItems, type ShapeContext } from './shapes';

export interface LottieImportOptions {
  /** Project name; defaults to the animation's `nm`. */
  name?: string;
  /** Prefix for every object and asset id (default "lottie-"). */
  idPrefix?: string;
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
  const ids: IdSource = {
    next: (kind) => {
      const n = (counters.get(kind) ?? 0) + 1;
      counters.set(kind, n);
      return `${prefix}${kind}-${n}`;
    },
  };
  const assets: VectorAsset[] = [];
  const count = { objects: 0 };
  const compSeconds = (f: number) => (f - ip) / fr;

  if (data.ddd === 1) warn('3D layers are imported flat.');
  if (Array.isArray(data.markers) && data.markers.length > 0) warn('Lottie markers are not imported.');

  const nodes: ONode[] = [];
  const layers = (data.layers as unknown[]).slice(0, LIMITS.objects);
  for (const raw of layers) {
    if (!isObj(raw) || raw.hd === true) continue;
    const ty = num(raw.ty, -1);
    const name = typeof raw.nm === 'string' && raw.nm ? raw.nm : `Layer ${num(raw.ind, nodes.length + 1)}`;
    if (raw.td === 1) {
      warn('Track mattes are not imported yet; the matte layers were left out.');
      continue;
    }
    if (num(raw.tt) > 0) warn('Track mattes are not imported yet; the matte layers were left out.');
    if (raw.parent !== undefined) warn('Layer parenting is not imported yet; child layers keep only their own transform.');
    if (Array.isArray(raw.masksProperties) && raw.masksProperties.length > 0) warn('Layer masks are not imported yet.');
    if (Array.isArray(raw.ef) && raw.ef.length > 0) warn('Layer effects are not imported.');
    if (ty === 3) continue; // a null layer only moves its children
    if (ty !== 4 && ty !== 1) {
      const kind = ty === 0 ? 'Precomposition' : ty === 2 ? 'Image' : ty === 5 ? 'Text' : 'This kind of';
      warn(`${kind} layers are not imported yet.`);
      continue;
    }

    const st = num(raw.st, 0);
    const sr = num(raw.sr, 1) > 0 ? num(raw.sr, 1) : 1;
    const ctx: ImportContext = { fr, toSeconds: (f) => (st + f * sr - ip) / fr, warn };
    const layerIp = num(raw.ip, ip);
    const layerOp = num(raw.op, op);
    if (layerOp <= layerIp || layerOp <= ip || layerIp >= op) continue;

    const { top, leaf, opacity } = transformGroups(raw.ks, ctx, ids, name, { autoOrient: raw.ao === 1 });
    const blend = BLEND[num(raw.bm, 0)];
    if (blend) top.obj.blendMode = blend;

    const sctx: ShapeContext = { ...ctx, ids, assets, count };
    if (ty === 4) {
      leaf.children!.push(...buildShapeItems(raw.shapes, sctx, { paints: [], trims: [] }, 0));
    } else {
      const solid = solidNode(raw, sctx);
      if (solid) leaf.children!.push(solid);
    }
    if (leaf.children!.length === 0) continue;

    // In and out points: opacity holds, folded into the layer's opacity when it doesn't animate.
    const window = windowTrack(compSeconds(layerIp), compSeconds(layerOp), duration);
    let node = top;
    if (window) {
      if (typeof opacity === 'number') setChannel(top.obj, 'opacity', scaleChannel(window, opacity));
      else {
        const wrap = groupNode(ids.next('group'), `${name} (in/out)`);
        setChannel(wrap.obj, 'opacity', window);
        wrap.children!.push(top);
        node = wrap;
      }
    }
    nodes.push(node);
  }

  pushDownOpacity(nodes, fr);
  const { objects } = flattenNodes(nodes);
  const project = createProject({
    name: opts.name ?? (typeof data.nm === 'string' && data.nm ? data.nm : 'Lottie animation'),
    width: Math.min(MAX_SIDE, Math.round(w)),
    height: Math.min(MAX_SIDE, Math.round(h)),
    fps: fr,
    duration,
    durationMode: 'manual',
    loop: true,
  });
  return { project: { ...project, assets, objects }, warnings };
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

function solidNode(raw: Record<string, unknown>, ctx: ShapeContext): ONode | undefined {
  const sw = num(raw.sw);
  const sh = num(raw.sh);
  if (!(sw > 0) || !(sh > 0)) return undefined;
  const color = typeof raw.sc === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(raw.sc) ? raw.sc.toLowerCase() : '#000000';
  const id = ctx.ids.next('shape');
  ctx.count.objects++;
  ctx.assets.push({ id: `${id}-asset`, kind: 'vector', name: 'Solid', shapeType: 'rect', style: { fill: color, stroke: 'none', strokeWidth: 0 } });
  const opacity: Channel = 1;
  const node: ONode = {
    obj: {
      id,
      name: 'Solid',
      assetId: `${id}-asset`,
      zOrder: 0,
      anchorMode: 'fraction',
      anchorX: 0.5,
      anchorY: 0.5,
      base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity },
      tracks: {},
      shapeBase: { width: sw, height: sh },
    },
  };
  return node;
}
