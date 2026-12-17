// Deco fills (roadmap 20, spec 2026-12-17-symmetry-deco-design): Animate-style Grid and Vine
// fills. Pure, seeded generators: where each copy goes, and the vine's stems. The editor and the
// agents' `decoFill` both turn these into objects with `buildDecoFill`, so they make the same thing.
import { createGroupObject, createSceneObject, createSymbolAsset, createVectorAsset, DEFAULT_TRANSFORM } from './project';
import type { Asset, PathData, Project, SceneObject, SymbolAsset, VectorStyle } from './types';

export type DecoKind = 'grid' | 'brick' | 'vine';
export const DECO_KINDS: readonly DecoKind[] = ['grid', 'brick', 'vine'];
export const DECO_MAX_ITEMS = 2000;

export interface DecoArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One copy of the tile / leaf: its centre, turn (degrees) and size factor. */
export interface DecoPlacement {
  x: number;
  y: number;
  rotation: number;
  scale: number;
}

export interface DecoGridOptions {
  /** Gap between tile centres (px). */
  spacingX: number;
  spacingY: number;
  /** 'brick' shifts every other row by half a step. */
  pattern: 'grid' | 'brick';
  /** Tile size factor (default 1) and turn (degrees, default 0). */
  scale?: number;
  rotation?: number;
  /** 0..1: random scatter of position, turn and size (seeded). Default 0. */
  jitter?: number;
  seed?: number;
}

export interface DecoVineOptions {
  /** Where the vine starts (default the bottom middle of the area). */
  startX?: number;
  startY?: number;
  /** Stem segment length in px (default 24). */
  segment?: number;
  /** How far a branch leans off its parent, degrees (default 35). */
  branchAngle?: number;
  /** 0..1: chance a stem node sprouts a side branch (default 0.3). */
  branchChance?: number;
  /** Segments per stem before it stops (default 24); branches get fewer. */
  length?: number;
  /** A leaf every this many segments (default 1). */
  leafEvery?: number;
  /** A flower at each stem's tip (default true). */
  flowers?: boolean;
  /** Leaf / flower size factor (default 1). */
  scale?: number;
  seed?: number;
}

export interface DecoVine {
  stems: PathData[];
  leaves: DecoPlacement[];
  flowers: DecoPlacement[];
}

/** mulberry32: small, fast, seedable. */
export function decoRandom(seed: number): () => number {
  let a = (Math.floor(seed) || 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tile centres covering `area` row by row (capped at DECO_MAX_ITEMS). */
export function decoGrid(area: DecoArea, opts: DecoGridOptions): DecoPlacement[] {
  const sx = Math.max(1, opts.spacingX);
  const sy = Math.max(1, opts.spacingY);
  const jitter = Math.min(1, Math.max(0, opts.jitter ?? 0));
  const rand = decoRandom(opts.seed ?? 1);
  const scale = Math.max(0.05, opts.scale ?? 1);
  const rotation = opts.rotation ?? 0;
  const out: DecoPlacement[] = [];
  const rows = Math.floor(area.height / sy) + 1;
  for (let r = 0; r < rows && out.length < DECO_MAX_ITEMS; r++) {
    const shift = opts.pattern === 'brick' && r % 2 === 1 ? sx / 2 : 0;
    const y = area.y + sy / 2 + r * sy;
    if (y > area.y + area.height) break;
    for (let x = area.x + sx / 2 + shift; x <= area.x + area.width && out.length < DECO_MAX_ITEMS; x += sx) {
      const j = (k: number) => (rand() * 2 - 1) * jitter * k;
      out.push({ x: x + j(sx / 3), y: y + j(sy / 3), rotation: rotation + j(45), scale: Math.max(0.05, scale * (1 + j(0.4))) });
    }
  }
  return out;
}

const inside = (a: DecoArea, x: number, y: number) => x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height;

/** A branching vine grown inside `area`: stems as smooth open paths, leaves along them, flowers at
 *  the tips. Seeded, so the same options always grow the same vine. */
export function decoVine(area: DecoArea, opts: DecoVineOptions = {}): DecoVine {
  const rand = decoRandom(opts.seed ?? 1);
  const seg = Math.max(4, opts.segment ?? 24);
  const lean = opts.branchAngle ?? 35;
  const chance = Math.min(1, Math.max(0, opts.branchChance ?? 0.3));
  const maxLen = Math.max(2, Math.round(opts.length ?? 24));
  const leafEvery = Math.max(1, Math.round(opts.leafEvery ?? 1));
  const scale = Math.max(0.05, opts.scale ?? 1);
  const out: DecoVine = { stems: [], leaves: [], flowers: [] };
  const queue: { x: number; y: number; heading: number; len: number; depth: number }[] = [
    { x: opts.startX ?? area.x + area.width / 2, y: opts.startY ?? area.y + area.height, heading: -90, len: maxLen, depth: 0 },
  ];
  let budget = DECO_MAX_ITEMS;
  while (queue.length && budget > 0 && out.stems.length < 200) {
    const b = queue.shift()!;
    const pts = [{ x: b.x, y: b.y }];
    let { x, y, heading } = b;
    let curl = (rand() < 0.5 ? -1 : 1) * (6 + rand() * 8); // each stem curls one way, gently
    for (let i = 1; i <= b.len && budget > 0; i++) {
      heading += curl + (rand() * 2 - 1) * 10;
      if (i % 6 === 0) curl = -curl; // S-curves
      const r = (heading * Math.PI) / 180;
      const nx = x + Math.cos(r) * seg;
      const ny = y + Math.sin(r) * seg;
      if (!inside(area, nx, ny)) break;
      x = nx;
      y = ny;
      pts.push({ x, y });
      if (i % leafEvery === 0) {
        const side = i % 2 === 0 ? 1 : -1;
        out.leaves.push({ x, y, rotation: heading + side * 60, scale: scale * (0.8 + rand() * 0.4) });
        budget--;
      }
      if (b.depth < 3 && i > 1 && i < b.len - 2 && rand() < chance) {
        const side = rand() < 0.5 ? -1 : 1;
        queue.push({ x, y, heading: heading + side * lean, len: Math.max(3, Math.round(b.len * (0.4 + rand() * 0.3))), depth: b.depth + 1 });
      }
    }
    if (pts.length < 2) continue;
    out.stems.push(smoothOpenPath(pts));
    budget--;
    if (opts.flowers !== false) {
      out.flowers.push({ x, y, rotation: heading, scale });
      budget--;
    }
  }
  return out;
}

/** Catmull-Rom through the points as cubic handles: a smooth open stem. */
function smoothOpenPath(pts: { x: number; y: number }[]): PathData {
  const nodes = pts.map((p, i) => {
    const prev = pts[i - 1] ?? p;
    const next = pts[i + 1] ?? p;
    const tx = (next.x - prev.x) / 6;
    const ty = (next.y - prev.y) / 6;
    return {
      anchor: { x: p.x, y: p.y },
      ...(i > 0 ? { in: { x: -tx, y: -ty } } : {}),
      ...(i < pts.length - 1 ? { out: { x: tx, y: ty } } : {}),
    };
  });
  return { nodes, closed: false };
}

// ---- objects ----

/** The built-in tile, leaf and flower drawings, centred on their origin. */
function squarePath(size: number): PathData {
  const h = size / 2;
  return { closed: true, nodes: [{ anchor: { x: -h, y: -h } }, { anchor: { x: h, y: -h } }, { anchor: { x: h, y: h } }, { anchor: { x: -h, y: h } }] };
}
function leafPath(len: number): PathData {
  const w = len * 0.35;
  return {
    closed: true,
    nodes: [
      { anchor: { x: 0, y: 0 }, out: { x: len * 0.3, y: -w }, in: { x: len * 0.3, y: w } },
      { anchor: { x: len, y: 0 }, in: { x: -len * 0.35, y: -w * 0.6 }, out: { x: -len * 0.35, y: w * 0.6 } },
    ],
  };
}
function flowerPath(r: number): PathData {
  const nodes = [];
  const petals = 5;
  for (let i = 0; i < petals * 2; i++) {
    const a = (Math.PI * i) / petals - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    nodes.push({ anchor: { x: Math.cos(a) * rr, y: Math.sin(a) * rr } });
  }
  return { closed: true, nodes };
}

export interface DecoFillOptions {
  kind: DecoKind;
  area: DecoArea;
  grid?: Partial<Omit<DecoGridOptions, 'pattern'>>;
  vine?: DecoVineOptions;
  /** A library symbol to repeat (the grid tile, or the vine's leaf); absent = the built-in drawing. */
  symbolId?: string;
  /** The vine's flower symbol; absent = the built-in flower. */
  flowerSymbolId?: string;
  /** Keep only copies whose centre passes this test (e.g. inside a selected shape). */
  keep?: (x: number, y: number) => boolean;
  /** Colours of the built-in drawings and the vine's stems. */
  color?: string;
  stemColor?: string;
  flowerColor?: string;
  ids: () => string;
  /** The first free zOrder in the scene: members stack from here, the group above them. */
  zOrder: number;
}

export interface DecoFillResult {
  objects: SceneObject[];
  assets: Asset[];
  groupId: string;
  count: number;
}

/** Turn a Deco fill into objects: one group holding symbol instances (and, for a vine, its stem
 *  paths). A built-in drawing becomes one new symbol shared by every copy. */
export function buildDecoFill(project: Project, opts: DecoFillOptions): DecoFillResult {
  const assets: Asset[] = [];
  const objects: SceneObject[] = [];
  const groupId = opts.ids();
  const builtin = (name: string, path: PathData, style: Partial<VectorStyle>): SymbolAsset => {
    const va = createVectorAsset('path', { id: opts.ids(), name, path, style: { fill: '#000000', stroke: 'none', strokeWidth: 0, ...style } });
    const leaf = createSceneObject(va.id, { id: opts.ids(), name, zOrder: 0, anchorX: 0, anchorY: 0, base: { ...DEFAULT_TRANSFORM } });
    const sym = createSymbolAsset({ id: opts.ids(), name, objects: [leaf], width: 32, height: 32 });
    assets.push(va, sym);
    return sym;
  };
  const symbolOr = (id: string | undefined, make: () => SymbolAsset): string => {
    if (id) {
      const a = project.assets.find((x) => x.id === id);
      if (!a || a.kind !== 'symbol') throw new Error(`no symbol "${id}"`);
      return id;
    }
    return make().id;
  };
  for (const id of [opts.symbolId, opts.flowerSymbolId]) {
    if (id && project.assets.find((x) => x.id === id)?.kind !== 'symbol') throw new Error(`no symbol "${id}"`);
  }
  const keep = opts.keep ?? (() => true);
  let z = opts.zOrder;
  const place = (symId: string, p: DecoPlacement, name: string) => {
    objects.push(
      createSceneObject(symId, {
        id: opts.ids(),
        name,
        zOrder: z++,
        parentId: groupId,
        anchorX: 0,
        anchorY: 0,
        base: { ...DEFAULT_TRANSFORM, x: p.x, y: p.y, rotation: p.rotation, scaleX: p.scale, scaleY: p.scale },
      }),
    );
  };
  if (opts.kind === 'vine') {
    const vine = decoVine(opts.area, opts.vine);
    const stemColor = opts.stemColor ?? '#2f6b2f';
    for (const stem of vine.stems) {
      if (!stem.nodes.some((n) => keep(n.anchor.x, n.anchor.y))) continue;
      const va = createVectorAsset('path', { id: opts.ids(), name: 'Stem', path: stem, style: { fill: 'none', stroke: stemColor, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } });
      assets.push(va);
      objects.push(createSceneObject(va.id, { id: opts.ids(), name: 'Stem', zOrder: z++, parentId: groupId, anchorX: 0, anchorY: 0, base: { ...DEFAULT_TRANSFORM } }));
    }
    const leaves = vine.leaves.filter((p) => keep(p.x, p.y));
    const flowers = vine.flowers.filter((p) => keep(p.x, p.y));
    if (leaves.length) {
      const leafId = symbolOr(opts.symbolId, () => builtin('Deco leaf', leafPath(14), { fill: opts.color ?? '#4c9a2a' }));
      for (const p of leaves) place(leafId, p, 'Leaf');
    }
    if (flowers.length) {
      const flowerId = symbolOr(opts.flowerSymbolId, () => builtin('Deco flower', flowerPath(8), { fill: opts.flowerColor ?? '#e0559b' }));
      for (const p of flowers) place(flowerId, p, 'Flower');
    }
  } else {
    const grid = decoGrid(opts.area, { spacingX: 24, spacingY: 24, ...opts.grid, pattern: opts.kind === 'brick' ? 'brick' : 'grid' });
    const tiles = grid.filter((p) => keep(p.x, p.y));
    if (tiles.length) {
      const tileId = symbolOr(opts.symbolId, () => builtin('Deco tile', squarePath(16), { fill: opts.color ?? '#3a7bd5' }));
      for (const p of tiles) place(tileId, p, 'Tile');
    }
  }
  const count = objects.length;
  const group = { ...createGroupObject({ id: groupId, anchorX: opts.area.x + opts.area.width / 2, anchorY: opts.area.y + opts.area.height / 2, zOrder: z }), name: opts.kind === 'vine' ? 'Deco vine' : 'Deco grid' };
  return { objects: count ? [...objects, group] : [], assets: count ? assets : [], groupId, count };
}

/** True for a usable Deco kind. */
export function isDecoKind(v: unknown): v is DecoKind {
  return typeof v === 'string' && (DECO_KINDS as readonly string[]).includes(v);
}

/** Even-odd point test against closed rings of [x, y] pairs (what `objectToWorldPolygon` gives). */
export function insidePairRings(rings: readonly (readonly (readonly [number, number])[])[], x: number, y: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
