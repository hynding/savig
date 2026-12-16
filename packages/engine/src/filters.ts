// Filters & color effects (spec 2026-11-13-filters-design.md). An object's `filters` stack is
// sampled at a time (static params, overridden by `filterTracks`), clamped, and turned into SVG
// filter primitives by ONE builder shared by the export string, the editor Stage and the runtime
// DOM update — so preview, export and raster can't drift.
import { interpolate } from './interpolate';
import { applyModifier } from './modifiers';
import { fmt } from './transform';
import { groupAncestors, maskContentRoot, maskDefId, resolveMaskTarget } from './mask';
import { parseHex } from './color';
import type { BlendMode, FilterKind, GradientStop, ObjectFilter, SceneObject } from './types';

export const FILTER_KINDS: readonly FilterKind[] = ['blur', 'dropShadow', 'glow', 'adjustColor', 'bevel', 'gradientGlow', 'gradientBevel', 'colorTransform'];

/** Bevel / gradient filter `type` param values (Flash's Inner / Outer / Full). */
export const FILTER_TYPES = ['inner', 'outer', 'full'] as const;

const bevelLike = (type: number, distance: number) => ({
  blur: { def: 4, min: 0, max: 200 },
  strength: { def: 1, min: 0, max: 10 },
  distance: { def: distance, min: -1000, max: 1000 },
  angle: { def: 45, min: -360, max: 360 },
  /** 0 inner, 1 outer, 2 full (rounded). */
  type: { def: type, min: 0, max: 2 },
  /** 1 = draw only the effect, not the object. */
  knockout: { def: 0, min: 0, max: 1 },
});

/** Per-kind numeric params with default and clamp range. Order = UI order. */
export const FILTER_PARAMS: Record<FilterKind, Record<string, { def: number; min: number; max: number }>> = {
  blur: { blur: { def: 4, min: 0, max: 200 } },
  dropShadow: {
    dx: { def: 4, min: -1000, max: 1000 },
    dy: { def: 4, min: -1000, max: 1000 },
    blur: { def: 4, min: 0, max: 200 },
    opacity: { def: 0.5, min: 0, max: 1 },
  },
  glow: {
    blur: { def: 6, min: 0, max: 200 },
    strength: { def: 1.5, min: 0, max: 10 },
    opacity: { def: 1, min: 0, max: 1 },
  },
  adjustColor: {
    brightness: { def: 0, min: -1, max: 1 },
    contrast: { def: 0, min: -1, max: 1 },
    saturation: { def: 0, min: -1, max: 1 },
    hue: { def: 0, min: -180, max: 180 },
  },
  bevel: bevelLike(0, 4),
  gradientGlow: bevelLike(1, 0),
  gradientBevel: bevelLike(0, 4),
  // Animate's Advanced colour effect: each channel becomes value × multiplier + offset (offsets in
  // 0..255 units), on unpremultiplied colour. Tint and brightness are special cases of it.
  colorTransform: {
    redMultiplier: { def: 1, min: -10, max: 10 },
    greenMultiplier: { def: 1, min: -10, max: 10 },
    blueMultiplier: { def: 1, min: -10, max: 10 },
    alphaMultiplier: { def: 1, min: -10, max: 10 },
    redOffset: { def: 0, min: -255, max: 255 },
    greenOffset: { def: 0, min: -255, max: 255 },
    blueOffset: { def: 0, min: -255, max: 255 },
    alphaOffset: { def: 0, min: -255, max: 255 },
  },
};

/** Kinds painted with a color ramp. */
export const RAMP_FILTER_KINDS: readonly FilterKind[] = ['gradientGlow', 'gradientBevel'];

/** Default ramps: a glow fading from clear at its edge to orange; a bevel from black shadow
 *  through clear to white highlight. */
export const FILTER_DEFAULT_RAMP: Partial<Record<FilterKind, GradientStop[]>> = {
  gradientGlow: [
    { offset: 0, color: '#ffffff', opacity: 0 },
    { offset: 1, color: '#ff9900', opacity: 1 },
  ],
  gradientBevel: [
    { offset: 0, color: '#000000', opacity: 1 },
    { offset: 0.5, color: '#808080', opacity: 0 },
    { offset: 1, color: '#ffffff', opacity: 1 },
  ],
};

/** The bevel's default shadow color (`color` holds the highlight). */
export const FILTER_DEFAULT_SHADOW_COLOR = '#000000';

export const FILTER_DEFAULT_COLOR: Partial<Record<FilterKind, string>> = { dropShadow: '#000000', glow: '#ffcc00', bevel: '#ffffff' };

export function isFilterKind(k: unknown): k is FilterKind {
  return typeof k === 'string' && (FILTER_KINDS as readonly string[]).includes(k);
}

/** Track key for a filter param. */
export const filterTrackKey = (filterId: string, param: string): string => `${filterId}.${param}`;

export interface ResolvedFilter {
  id: string;
  kind: FilterKind;
  params: Record<string, number>;
  color?: string;
  /** Bevel: shadow color. */
  shadowColor?: string;
  /** Gradient kinds: the ramp, sorted by offset. */
  ramp?: GradientStop[];
}

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

/** The object's ENABLED filters at `time`, every known param present and clamped. Unknown kinds
 *  and params are dropped. [] when the object has no filters. */
export function sampleFilters(obj: SceneObject, time: number): ResolvedFilter[] {
  if (!obj.filters || obj.filters.length === 0) return [];
  const out: ResolvedFilter[] = [];
  for (const f of obj.filters) {
    if (f.enabled === false || !isFilterKind(f.kind)) continue;
    const params: Record<string, number> = {};
    for (const [name, spec] of Object.entries(FILTER_PARAMS[f.kind])) {
      const track = obj.filterTracks?.[filterTrackKey(f.id, name)];
      const at = (t: number) => (track && track.length > 0 ? interpolate(track, t) : f.params?.[name] ?? spec.def);
      const key = `filter:${f.id}.${name}` as const;
      const m = obj.modifiers?.[key];
      const raw = m ? applyModifier(m, key, track, time, at) : at(time);
      params[name] = clamp(raw, spec.min, spec.max);
    }
    const color = FILTER_DEFAULT_COLOR[f.kind] !== undefined ? f.color ?? FILTER_DEFAULT_COLOR[f.kind] : undefined;
    const extra: Partial<ResolvedFilter> = {};
    if (f.kind === 'bevel') extra.shadowColor = f.shadowColor ?? FILTER_DEFAULT_SHADOW_COLOR;
    if (RAMP_FILTER_KINDS.includes(f.kind)) extra.ramp = filterRamp(f);
    out.push({ id: f.id, kind: f.kind, params, ...(color !== undefined ? { color } : {}), ...extra });
  }
  return out;
}

/** A gradient filter's ramp: its own stops when it has at least two, else the default; sorted. */
export function filterRamp(f: Pick<ObjectFilter, 'kind' | 'ramp'>): GradientStop[] {
  const own = Array.isArray(f.ramp) && f.ramp.length >= 2 ? f.ramp : FILTER_DEFAULT_RAMP[f.kind] ?? [];
  return [...own].sort((a, b) => a.offset - b.offset);
}

/** N samples (0..1) of one channel of a ramp, for feFunc tables. */
const RAMP_SAMPLES = 17;
function rampTables(ramp: GradientStop[]): { r: string; g: string; b: string; a: string } {
  const cols = { r: [] as number[], g: [] as number[], b: [] as number[], a: [] as number[] };
  for (let i = 0; i < RAMP_SAMPLES; i++) {
    const t = i / (RAMP_SAMPLES - 1);
    let j = 0;
    while (j < ramp.length - 1 && ramp[j + 1].offset < t) j++;
    const s0 = ramp[Math.min(j, ramp.length - 1)];
    const s1 = ramp[Math.min(j + 1, ramp.length - 1)];
    const span = s1.offset - s0.offset;
    const u = t <= s0.offset ? 0 : t >= s1.offset ? 1 : span > 0 ? (t - s0.offset) / span : 0;
    const c0 = parseHex(s0.color) ?? { r: 0, g: 0, b: 0 };
    const c1 = parseHex(s1.color) ?? { r: 0, g: 0, b: 0 };
    cols.r.push((c0.r + (c1.r - c0.r) * u) / 255);
    cols.g.push((c0.g + (c1.g - c0.g) * u) / 255);
    cols.b.push((c0.b + (c1.b - c0.b) * u) / 255);
    const o0 = s0.opacity ?? 1;
    const o1 = s1.opacity ?? 1;
    cols.a.push(o0 + (o1 - o0) * u);
  }
  const j = (v: number[]) => v.map((x) => fmt(Math.round(x * 1000) / 1000)).join(' ');
  return { r: j(cols.r), g: j(cols.g), b: j(cols.b), a: j(cols.a) };
}

/** True iff the object has at least one enabled, known filter (structure is time-invariant). */
export function hasActiveFilters(obj: SceneObject): boolean {
  return !!obj.filters?.some((f) => f.enabled !== false && isFilterKind(f.kind));
}

/** One SVG filter primitive (possibly with child elements, e.g. feFuncR). Attribute values are
 *  raw strings — string emitters must escape them. */
export interface FilterPrimitive {
  tag: string;
  attrs: Record<string, string>;
  children?: FilterPrimitive[];
}

/** SVG primitives for a resolved filter stack, chained: the first reads SourceGraphic, each later
 *  filter reads the previous one's result. The STRUCTURE depends only on the kinds (never on
 *  animated values), so per-frame updates and SMIL can address primitives by index. */
export function filterPrimitives(filters: ResolvedFilter[]): FilterPrimitive[] {
  const prims: FilterPrimitive[] = [];
  let input = 'SourceGraphic';
  filters.forEach((f, k) => {
    const r = (s: string) => `f${k}${s}`;
    const p = f.params;
    switch (f.kind) {
      case 'blur':
        prims.push({ tag: 'feGaussianBlur', attrs: { in: input, stdDeviation: fmt(p.blur), result: r('') } });
        break;
      case 'dropShadow':
        prims.push({
          tag: 'feDropShadow',
          attrs: { in: input, dx: fmt(p.dx), dy: fmt(p.dy), stdDeviation: fmt(p.blur), 'flood-color': f.color ?? '#000000', 'flood-opacity': fmt(p.opacity), result: r('') },
        });
        break;
      case 'glow':
        prims.push(
          { tag: 'feGaussianBlur', attrs: { in: input, stdDeviation: fmt(p.blur), result: r('b') } },
          { tag: 'feFlood', attrs: { 'flood-color': f.color ?? '#ffcc00', 'flood-opacity': fmt(p.opacity), result: r('c') } },
          { tag: 'feComposite', attrs: { in: r('c'), in2: r('b'), operator: 'in', result: r('g') } },
          { tag: 'feComponentTransfer', attrs: { in: r('g'), result: r('s') }, children: [{ tag: 'feFuncA', attrs: { type: 'linear', slope: fmt(p.strength) } }] },
          { tag: 'feMerge', attrs: { result: r('') }, children: [{ tag: 'feMergeNode', attrs: { in: r('s') } }, { tag: 'feMergeNode', attrs: { in: input } }] },
        );
        break;
      case 'bevel':
      case 'gradientGlow':
      case 'gradientBevel':
        prims.push(...bevelPrimitives(f, input, r));
        break;
      case 'colorTransform': {
        const o = (v: number) => fmt(v / 255);
        const values = [
          fmt(p.redMultiplier), '0', '0', '0', o(p.redOffset),
          '0', fmt(p.greenMultiplier), '0', '0', o(p.greenOffset),
          '0', '0', fmt(p.blueMultiplier), '0', o(p.blueOffset),
          '0', '0', '0', fmt(p.alphaMultiplier), o(p.alphaOffset),
        ].join(' ');
        prims.push({ tag: 'feColorMatrix', attrs: { in: input, type: 'matrix', values, result: r('') } });
        break;
      }
      case 'adjustColor': {
        const slope = 1 + p.contrast;
        const intercept = 0.5 * (1 - slope) + p.brightness;
        const lin = { type: 'linear', slope: fmt(slope), intercept: fmt(intercept) };
        prims.push(
          { tag: 'feColorMatrix', attrs: { in: input, type: 'hueRotate', values: fmt(p.hue), result: r('h') } },
          { tag: 'feColorMatrix', attrs: { in: r('h'), type: 'saturate', values: fmt(1 + p.saturation), result: r('s') } },
          {
            tag: 'feComponentTransfer',
            attrs: { in: r('s'), result: r('') },
            children: [{ tag: 'feFuncR', attrs: lin }, { tag: 'feFuncG', attrs: lin }, { tag: 'feFuncB', attrs: lin }],
          },
        );
        break;
      }
    }
    input = r('');
  });
  return prims;
}

/** Bevel, gradient glow and gradient bevel (roadmap 17). The structure is fixed per kind; type
 *  (inner / outer / full) and knockout are arithmetic coefficients, so they animate too. */
function bevelPrimitives(f: ResolvedFilter, input: string, r: (s: string) => string): FilterPrimitive[] {
  const p = f.params;
  const rad = (p.angle * Math.PI) / 180;
  const ox = p.distance * Math.cos(rad);
  const oy = p.distance * Math.sin(rad);
  const type = Math.round(p.type); // 0 inner, 1 outer, 2 full
  const out: FilterPrimitive[] = [{ tag: 'feGaussianBlur', attrs: { in: input, stdDeviation: fmt(p.blur), result: r('b') } }];
  let effect: string;
  if (f.kind === 'gradientGlow') {
    out.push(
      { tag: 'feOffset', attrs: { in: r('b'), dx: fmt(ox), dy: fmt(oy), result: r('o') } },
      { tag: 'feComponentTransfer', attrs: { in: r('o'), result: r('g') }, children: [{ tag: 'feFuncA', attrs: { type: 'linear', slope: fmt(p.strength) } }] },
    );
    out.push(...rampPrimitives(r('g'), f.ramp ?? [], r));
    effect = r('e');
  } else {
    // Light comes from `angle`: the highlight is where the blurred shape, seen from the light,
    // is stronger than seen from the other side.
    out.push(
      { tag: 'feOffset', attrs: { in: r('b'), dx: fmt(-ox), dy: fmt(-oy), result: r('n') } },
      { tag: 'feOffset', attrs: { in: r('b'), dx: fmt(ox), dy: fmt(oy), result: r('s') } },
    );
    if (f.kind === 'bevel') {
      out.push(
        { tag: 'feComposite', attrs: { in: r('n'), in2: r('s'), operator: 'arithmetic', k1: '0', k2: fmt(p.strength), k3: fmt(-p.strength), k4: '0', result: r('h') } },
        { tag: 'feComposite', attrs: { in: r('s'), in2: r('n'), operator: 'arithmetic', k1: '0', k2: fmt(p.strength), k3: fmt(-p.strength), k4: '0', result: r('d') } },
        { tag: 'feFlood', attrs: { 'flood-color': f.color ?? '#ffffff', 'flood-opacity': '1', result: r('hc') } },
        { tag: 'feComposite', attrs: { in: r('hc'), in2: r('h'), operator: 'in', result: r('hh') } },
        { tag: 'feFlood', attrs: { 'flood-color': f.shadowColor ?? FILTER_DEFAULT_SHADOW_COLOR, 'flood-opacity': '1', result: r('sc') } },
        { tag: 'feComposite', attrs: { in: r('sc'), in2: r('d'), operator: 'in', result: r('ss') } },
        { tag: 'feMerge', attrs: { result: r('e') }, children: [{ tag: 'feMergeNode', attrs: { in: r('ss') } }, { tag: 'feMergeNode', attrs: { in: r('hh') } }] },
      );
    } else {
      const k = p.strength / 2;
      out.push({ tag: 'feComposite', attrs: { in: r('n'), in2: r('s'), operator: 'arithmetic', k1: '0', k2: fmt(k), k3: fmt(-k), k4: '0.5', result: r('v') } });
      out.push(...rampPrimitives(r('v'), f.ramp ?? [], r));
    }
    effect = r('e');
  }
  // Inner keeps the effect inside the shape, outer outside it, full everywhere.
  out.push(
    { tag: 'feFlood', attrs: { 'flood-color': '#ffffff', 'flood-opacity': '1', result: r('w') } },
    { tag: 'feComposite', attrs: { in: r('w'), in2: input, operator: 'in', result: r('m') } },
    { tag: 'feComposite', attrs: { in: effect, in2: r('m'), operator: 'arithmetic', k1: type === 0 ? '1' : type === 1 ? '-1' : '0', k2: type === 0 ? '0' : '1', k3: '0', k4: '0', result: r('c') } },
    { tag: 'feComponentTransfer', attrs: { in: input, result: r('k') }, children: [{ tag: 'feFuncA', attrs: { type: 'linear', slope: fmt(1 - p.knockout) } }] },
    { tag: 'feComposite', attrs: { in: r('c'), in2: r('k'), operator: 'over', result: r('') } },
  );
  return out;
}

/** Map an image's alpha through a color ramp: alpha -> RGBA, then table lookups. Result `e`. */
function rampPrimitives(from: string, ramp: GradientStop[], r: (s: string) => string): FilterPrimitive[] {
  const t = rampTables(ramp.length >= 2 ? ramp : [{ offset: 0, color: '#000000', opacity: 0 }, { offset: 1, color: '#ffffff', opacity: 1 }]);
  return [
    { tag: 'feColorMatrix', attrs: { in: from, type: 'matrix', values: '0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0', result: r('q') } },
    {
      tag: 'feComponentTransfer',
      attrs: { in: r('q'), result: r('e') },
      children: [
        { tag: 'feFuncR', attrs: { type: 'table', tableValues: t.r } },
        { tag: 'feFuncG', attrs: { type: 'table', tableValues: t.g } },
        { tag: 'feFuncB', attrs: { type: 'table', tableValues: t.b } },
        { tag: 'feFuncA', attrs: { type: 'table', tableValues: t.a } },
      ],
    },
  ];
}

/** Def id of an object's filter: unique per instance path (like mask def ids). */
export function filterDefId(idPrefix: string, objectId: string): string {
  return `savig-filter-${idPrefix ? `${idPrefix}/` : ''}${objectId}`;
}

/** Attributes of the `<filter>` element itself (region generous enough for blur + offsets). */
export const FILTER_ELEMENT_ATTRS: Record<string, string> = {
  x: '-50%',
  y: '-50%',
  width: '200%',
  height: '200%',
  'color-interpolation-filters': 'sRGB',
};

/** A new filter entry with defaults for `kind`. */
export function createFilter(kind: FilterKind, id: string, overrides: Partial<Omit<ObjectFilter, 'id' | 'kind'>> = {}): ObjectFilter {
  const params: Record<string, number> = {};
  for (const [name, spec] of Object.entries(FILTER_PARAMS[kind])) params[name] = spec.def;
  const color = FILTER_DEFAULT_COLOR[kind];
  const ramp = FILTER_DEFAULT_RAMP[kind];
  return {
    id,
    kind,
    params: { ...params, ...(overrides.params ?? {}) },
    ...(color ? { color: overrides.color ?? color } : {}),
    ...(kind === 'bevel' ? { shadowColor: overrides.shadowColor ?? FILTER_DEFAULT_SHADOW_COLOR } : {}),
    ...(ramp ? { ramp: structuredClone(overrides.ramp ?? ramp) } : {}),
    ...(overrides.enabled === false ? { enabled: false } : {}),
  };
}

/** True iff any object in `asset`'s subtree (through nested symbols) has active filters. */
export function symbolUsesFilters(
  asset: { id: string; objects: SceneObject[] },
  assetsById: Map<string, { id: string; kind: string; objects?: SceneObject[] }>,
  visited: Set<string> = new Set(),
): boolean {
  if (visited.has(asset.id)) return false;
  visited.add(asset.id);
  for (const o of asset.objects) {
    if (hasActiveFilters(o)) return true;
    const child = assetsById.get(o.assetId);
    if (child && child.kind === 'symbol' && child.objects && symbolUsesFilters({ id: child.id, objects: child.objects }, assetsById, visited)) return true;
  }
  return false;
}

/** One wrapper around a drawn leaf (outermost first in `InstanceLeaf.wrapChain`): a mask, or an
 *  object's filter. A filter ref carries its owner and the owner's LOCAL sample time so any
 *  renderer can build the `<filter>` def (`filterPrimitives(sampleFilters(owner, time))`). */
export type WrapRef =
  | { kind: 'mask'; id: string }
  | { kind: 'filter'; id: string; owner: SceneObject; time: number }
  | { kind: 'blend'; id: string; mode: BlendMode };

/** Every stored blend mode, in the order the editor lists them (spec 2026-11-15-blend-modes). */
export const BLEND_MODES: readonly BlendMode[] = [
  'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
];

export function isBlendMode(v: unknown): v is BlendMode {
  return typeof v === 'string' && (BLEND_MODES as readonly string[]).includes(v);
}

/** Identity of a blend wrapper (one per blended node and instance path). */
export const blendWrapId = (idPrefix: string, objectId: string): string => `savig-blend-${idPrefix ? `${idPrefix}/` : ''}${objectId}`;

/** The wrappers `obj` contributes within its own object list, OUTERMOST first: walking from the
 *  outermost group ancestor down to `obj`, each node adds its blend mode, its honoured mask and
 *  then its filter (a node is filtered, then masked, then blended with what lies beneath, as CSS
 *  composites one element). Mask content contributes nothing. */
export function ownWrapChain(
  obj: SceneObject,
  objectsById: Map<string, SceneObject>,
  idPrefix: string,
  time: number,
): WrapRef[] {
  if (maskContentRoot(obj, objectsById)) return [];
  const out: WrapRef[] = [];
  for (const node of [...groupAncestors(obj, objectsById).reverse(), obj]) {
    if (node.blendMode && isBlendMode(node.blendMode)) out.push({ kind: 'blend', id: blendWrapId(idPrefix, node.id), mode: node.blendMode });
    const m = resolveMaskTarget(node, objectsById);
    if (m) out.push({ kind: 'mask', id: maskDefId(idPrefix, m.id) });
    if (hasActiveFilters(node)) out.push({ kind: 'filter', id: filterDefId(idPrefix, node.id), owner: node, time });
  }
  return out;
}

/** True iff the ref lists name the same wrappers (by kind + id) in the same order. */
export function sameWrapChain(a: readonly WrapRef[] | undefined, b: readonly WrapRef[] | undefined): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((r, k) => r.kind === y[k].kind && r.id === y[k].id);
}

/** A leaf's effective wrapper list: `wrapChain` when present (some filter applies), otherwise its
 *  mask chain as mask refs. */
export function leafWrapChain(leaf: { wrapChain?: WrapRef[]; maskChain?: string[] }): WrapRef[] {
  return leaf.wrapChain ?? (leaf.maskChain ?? []).map((id) => ({ kind: 'mask' as const, id }));
}
