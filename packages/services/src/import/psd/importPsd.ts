// Photoshop import (roadmap 19, spec 2026-12-16-psd-import-design): every pixel layer becomes a
// PNG bitmap placed where it sat on the canvas, groups become groups, and visibility, opacity
// (with fill opacity), blend modes, layer / group masks and clipping masks carry over. Masks and
// clipping are baked into each bitmap's alpha, so the picture matches with nothing to set up.
import { createProject, type BlendMode, type ImageAsset, type Project, type SceneObject } from '@savig/engine';
import { bytesToBase64 } from '../../bytes';
import { encodeRgbaPng } from '../../export/apng';
import { PsdImportError } from '../../errors';
import { flattenNodes, groupNode, type ONode } from '../lottie/build';
import { readPsd, type PsdLayerRecord, type PsdMask, type PsdRect } from './readPsd';

export { isPsd, MAX_PSD_BYTES } from './readPsd';

export interface PsdImportOptions {
  /** Project name; defaults to "Photoshop document". */
  name?: string;
  /** Prefix for every object and asset id (default "psd-"). */
  idPrefix?: string;
}

export interface PsdImportResult {
  project: Project;
  /** Things the import could not carry over, once each. */
  warnings: string[];
}

export const PSD_FILE_PATTERN = /\.(psd|psb)$/i;

const BLEND: Record<string, BlendMode | null> = {
  norm: null, pass: null, 'mul ': 'multiply', scrn: 'screen', over: 'overlay', dark: 'darken', lite: 'lighten',
  'div ': 'color-dodge', idiv: 'color-burn', hLit: 'hard-light', sLit: 'soft-light', diff: 'difference',
  smud: 'exclusion', 'hue ': 'hue', 'sat ': 'saturation', colr: 'color', 'lum ': 'luminosity',
};
const BLEND_NAMES: Record<string, string> = {
  diss: 'Dissolve', lbrn: 'Linear Burn', dkCl: 'Darker Color', lddg: 'Linear Dodge (Add)', lgCl: 'Lighter Color',
  vLit: 'Vivid Light', lLit: 'Linear Light', pLit: 'Pin Light', hMix: 'Hard Mix', fsub: 'Subtract', fdiv: 'Divide',
};
const ADJUSTMENT_KEYS = new Set(['levl', 'curv', 'brit', 'hue ', 'hue2', 'blnc', 'selc', 'mixr', 'grdm', 'thrs', 'post', 'nvrt', 'vibA', 'phfl', 'expA', 'blwh', 'clrL']);
const FILL_KEYS = new Set(['SoCo', 'GdFl', 'PtFl']);
const EFFECT_KEYS = new Set(['lfx2', 'lrFX', 'lmfx']);

interface LayerNode {
  kind: 'layer';
  rec: PsdLayerRecord;
}
interface GroupNode {
  kind: 'group';
  rec?: PsdLayerRecord;
  /** Bottom first. */
  children: TreeNode[];
}
type TreeNode = LayerNode | GroupNode;

/** Records (bottom first) into a tree: a group's end marker comes first, its header last. */
function buildTree(layers: PsdLayerRecord[]): GroupNode {
  const root: GroupNode = { kind: 'group', children: [] };
  const stack: GroupNode[] = [root];
  for (const rec of layers) {
    if (rec.section === 'group-end') {
      stack.push({ kind: 'group', children: [] });
    } else if (rec.section === 'group-open' || rec.section === 'group-closed') {
      const g = stack.length > 1 ? stack.pop()! : { kind: 'group' as const, children: [] };
      g.rec = rec;
      stack[stack.length - 1].children.push(g);
    } else {
      stack[stack.length - 1].children.push({ kind: 'layer', rec });
    }
  }
  while (stack.length > 1) {
    const g = stack.pop()!;
    stack[stack.length - 1].children.push(g);
  }
  return root;
}

/** A mask value (0..255) at a canvas pixel. */
function maskAt(m: PsdMask, x: number, y: number): number {
  const { rect } = m;
  if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return m.defaultColor;
  return m.pixels[(y - rect.top) * (rect.right - rect.left) + (x - rect.left)];
}

/** An alpha source in canvas coordinates: a mask, or another layer's own alpha. */
type AlphaSource = (x: number, y: number) => number;

function layerAlpha(rec: PsdLayerRecord, own: AlphaSource[]): AlphaSource {
  const { rect } = rec;
  const w = rect.right - rect.left;
  return (x, y) => {
    if (!rec.rgba || x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return 0;
    let a = rec.rgba[((y - rect.top) * w + (x - rect.left)) * 4 + 3];
    for (const s of own) a = (a * s(x, y)) / 255;
    return a;
  };
}

/** Apply the alpha sources and trim to what is left; null when nothing is visible. */
function bakeLayer(rec: PsdLayerRecord, sources: AlphaSource[]): { rect: PsdRect; rgba: Uint8Array } | null {
  if (!rec.rgba) return null;
  const { rect } = rec;
  const w = rect.right - rect.left;
  const h = rect.bottom - rect.top;
  const px = sources.length ? new Uint8Array(rec.rgba) : rec.rgba;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4 + 3;
      let a = px[i];
      if (a && sources.length) {
        for (const s of sources) a = (a * s(x + rect.left, y + rect.top)) / 255;
        a = Math.round(a);
        px[i] = a;
      }
      if (a) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  if (tw === w && th === h) return { rect, rgba: px };
  const out = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) out.set(px.subarray(((y + minY) * w + minX) * 4, ((y + minY) * w + minX + tw) * 4), y * tw * 4);
  return { rect: { left: rect.left + minX, top: rect.top + minY, right: rect.left + minX + tw, bottom: rect.top + minY + th }, rgba: out };
}

/** Import a Photoshop document as a new project. Throws `PsdImportError`. */
export function importPsd(bytes: Uint8Array, opts: PsdImportOptions = {}): PsdImportResult {
  const doc = readPsd(bytes);
  const warnings: string[] = [...doc.warnings];
  const warn = (m: string) => {
    if (!warnings.includes(m)) warnings.push(m);
  };
  const prefix = opts.idPrefix ?? 'psd-';
  const counters = new Map<string, number>();
  const next = (kind: string) => {
    const n = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, n);
    return `${prefix}${kind}-${n}`;
  };
  const assets: ImageAsset[] = [];
  const blendOf = (key: string | undefined): BlendMode | undefined => {
    if (!key) return undefined;
    if (key in BLEND) return BLEND[key] ?? undefined;
    // Some writers store the key byte-reversed ('mron' for 'norm').
    const reversed = [...key].reverse().join('');
    if (reversed in BLEND) return BLEND[reversed] ?? undefined;
    warn(`Blend mode "${BLEND_NAMES[key] ?? key.trim()}" was drawn as Normal.`);
    return undefined;
  };
  const enabledMask = (rec: PsdLayerRecord | undefined): AlphaSource[] => {
    const m = rec?.mask;
    return m && !m.disabled ? [(x, y) => maskAt(m, x, y)] : [];
  };
  const bitmap = (name: string, rect: PsdRect, rgba: Uint8Array): ImageAsset => {
    const width = rect.right - rect.left;
    const height = rect.bottom - rect.top;
    const png = encodeRgbaPng({ width, height, pixels: rgba });
    const asset: ImageAsset = { id: next('bitmap'), kind: 'image', name, mimeType: 'image/png', dataUrl: `data:image/png;base64,${bytesToBase64(png)}`, width, height };
    assets.push(asset);
    return asset;
  };
  const leaf = (name: string, asset: ImageAsset, rect: PsdRect, opacity: number): ONode => ({
    obj: { id: next('layer'), name, assetId: asset.id, zOrder: 0, anchorX: 0, anchorY: 0, base: { x: rect.left, y: rect.top, scaleX: 1, scaleY: 1, rotation: 0, opacity }, tracks: {} },
  });

  /** Children bottom first in, ONodes top first out. */
  const build = (children: TreeNode[], inherited: AlphaSource[], groupOpacity: number): ONode[] => {
    const out: ONode[] = [];
    let base: { rec: PsdLayerRecord; alpha: AlphaSource; hidden: boolean; opacity: number; blend?: BlendMode } | null = null;
    for (const node of children) {
      if (node.kind === 'group') {
        base = null;
        const rec = node.rec;
        if (rec?.clipping) warn('Clipping masks on groups are not imported.');
        if (rec?.keys.some((k) => k === 'vmsk' || k === 'vsms')) warn('Vector masks are not imported.');
        const op = (rec ? rec.opacity / 255 : 1) * groupOpacity;
        const kids = build(node.children, [...inherited, ...enabledMask(rec)], op);
        if (!kids.length) continue;
        const g = groupNode(next('group'), rec?.name || 'Group');
        g.children = kids;
        if (rec?.hidden) g.obj.hidden = true;
        const blend = blendOf(rec?.sectionBlendKey ?? rec?.blendKey);
        if (blend) g.obj.blendMode = blend;
        out.unshift(g);
        continue;
      }
      const rec = node.rec;
      const keys = new Set(rec.keys);
      if ([...keys].some((k) => ADJUSTMENT_KEYS.has(k))) {
        warn('Adjustment layers are left out.');
        continue;
      }
      if ([...keys].some((k) => FILL_KEYS.has(k))) {
        warn('Fill layers (solid colour, gradient, pattern) are left out.');
        continue;
      }
      if ([...keys].some((k) => EFFECT_KEYS.has(k))) warn('Layer effects (shadows, strokes, glows) are not imported.');
      if (keys.has('vmsk') || keys.has('vsms')) warn('Vector masks are not imported.');
      if (keys.has('TySh') || keys.has('tySh')) warn('Text layers were imported as pictures.');
      const own = enabledMask(rec);
      const clippedTo = rec.clipping ? base : null;
      if (!rec.clipping) base = null;
      const sources = [...inherited, ...own];
      let opacity = (rec.opacity / 255) * (rec.fillOpacity / 255) * groupOpacity;
      let hidden = rec.hidden;
      const blend = blendOf(rec.blendKey);
      if (clippedTo) {
        sources.push(clippedTo.alpha);
        opacity *= clippedTo.opacity;
        hidden = hidden || clippedTo.hidden;
      }
      if (!rec.clipping) {
        base = { rec, alpha: layerAlpha(rec, own), hidden: rec.hidden, opacity: rec.opacity / 255 };
      }
      const baked = bakeLayer(rec, sources);
      if (!baked) continue;
      const name = rec.name || 'Layer';
      const n = leaf(name, bitmap(name, baked.rect, baked.rgba), baked.rect, Math.round(opacity * 1000) / 1000);
      if (hidden) n.obj.hidden = true;
      if (blend) n.obj.blendMode = blend;
      out.unshift(n);
    }
    return out;
  };

  let nodes = build(buildTree(doc.layers).children, [], 1);
  if (!doc.layers.length) {
    if (!doc.composite) throw new PsdImportError('The Photoshop document has no layers and no merged image.');
    const rect = { left: 0, top: 0, right: doc.width, bottom: doc.height };
    const baked = bakeLayer({ name: 'Background', rect, opacity: 255, fillOpacity: 255, blendKey: 'norm', clipping: false, hidden: false, section: 'layer', rgba: doc.composite, keys: [] }, []);
    nodes = baked ? [leaf('Background', bitmap('Background', baked.rect, baked.rgba), baked.rect, 1)] : [];
  }
  const project = createProject({ name: opts.name ?? 'Photoshop document', width: doc.width, height: doc.height });
  const { objects } = flattenNodes(nodes);
  project.assets = assets;
  project.objects = objects as SceneObject[];
  return { project, warnings };
}
