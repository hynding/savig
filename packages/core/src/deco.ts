// Deco fills (roadmap 20, spec 2026-12-17-symmetry-deco-design), agent surface. Fail loud.
import { buildDecoFill, insidePairRings, isDecoKind, objectToWorldPolygon, DECO_KINDS, type DecoArea, type DecoGridOptions, type DecoKind, type DecoVineOptions, type Project } from '@savig/engine';
import { entityAABB } from '@savig/interaction';

export interface DecoFillInput {
  kind: DecoKind;
  /** Where to fill: a box, or the id of an object to fill (its box; a drawing's own outline).
   *  Absent = the artboard. */
  area?: DecoArea;
  inObject?: string;
  grid?: Partial<Omit<DecoGridOptions, 'pattern'>>;
  vine?: DecoVineOptions;
  /** A library symbol to repeat (the tile, or the vine's leaf); absent = a built-in drawing. */
  symbolId?: string;
  flowerSymbolId?: string;
  color?: string;
  /** Id for the new group. */
  id?: string;
  name?: string;
}

const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Fill with a grid, brick or vine of copies as one group. Returns the group id and how many copies. */
export function decoFill(project: Project, input: DecoFillInput): { project: Project; id: string; count: number } {
  if (!isDecoKind(input.kind)) throw new Error(`savig/core: deco kind must be one of ${DECO_KINDS.join(', ')}`);
  if (input.id !== undefined && project.objects.some((o) => o.id === input.id)) throw new Error(`savig/core: id "${input.id}" is taken`);
  for (const [k, v] of Object.entries({ ...input.grid, ...input.vine })) {
    if (k !== 'flowers' && v !== undefined && !finite(v)) throw new Error(`savig/core: deco ${k} must be a number`);
  }
  if (input.grid?.spacingX !== undefined && input.grid.spacingX < 1) throw new Error('savig/core: deco spacingX must be at least 1');
  if (input.grid?.spacingY !== undefined && input.grid.spacingY < 1) throw new Error('savig/core: deco spacingY must be at least 1');
  let area: DecoArea = input.area ?? { x: 0, y: 0, width: project.meta.width, height: project.meta.height };
  if (input.area && !(finite(area.x) && finite(area.y) && finite(area.width) && finite(area.height) && area.width > 0 && area.height > 0)) {
    throw new Error('savig/core: deco area must be { x, y, width, height } with a positive size');
  }
  let keep: ((x: number, y: number) => boolean) | undefined;
  if (input.inObject !== undefined) {
    const obj = project.objects.find((o) => o.id === input.inObject);
    if (!obj) throw new Error(`savig/core: no object "${input.inObject}"`);
    const box = entityAABB(obj, project.objects, project.assets, 0);
    if (!box) throw new Error(`savig/core: "${input.inObject}" has no area to fill`);
    area = { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY };
    if (project.assets.find((a) => a.id === obj.assetId)?.kind === 'vector') {
      const rings = objectToWorldPolygon(project, obj, 0);
      if (rings.length && rings[0].length > 3) keep = (x, y) => insidePairRings(rings, x, y);
    }
  }
  const taken = new Set([...project.objects.map((o) => o.id), ...project.assets.map((a) => a.id)]);
  const ids = () => {
    let n = 1;
    while (taken.has(`deco${n}`)) n++;
    const id = `deco${n}`;
    taken.add(id);
    return id;
  };
  let r;
  try {
    r = buildDecoFill(project, {
      kind: input.kind,
      area,
      ...(input.grid ? { grid: input.grid } : {}),
      ...(input.vine ? { vine: input.vine } : {}),
      ...(input.symbolId ? { symbolId: input.symbolId } : {}),
      ...(input.flowerSymbolId ? { flowerSymbolId: input.flowerSymbolId } : {}),
      ...(input.color ? { color: input.color } : {}),
      ...(keep ? { keep } : {}),
      ids,
      zOrder: project.objects.reduce((m, o) => Math.max(m, o.zOrder + 1), 0),
    });
  } catch (e) {
    throw new Error(`savig/core: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (r.count === 0) throw new Error('savig/core: nothing fits there (try a smaller spacing or a bigger area)');
  const rename = (o: (typeof r.objects)[number]) => {
    if (o.id === r.groupId) return { ...o, id: input.id ?? o.id, ...(input.name ? { name: input.name } : {}) };
    return input.id && o.parentId === r.groupId ? { ...o, parentId: input.id } : o;
  };
  return {
    project: { ...project, assets: [...project.assets, ...r.assets], objects: [...project.objects, ...r.objects.map(rename)] },
    id: input.id ?? r.groupId,
    count: r.count,
  };
}
