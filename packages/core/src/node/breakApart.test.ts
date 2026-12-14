import { beforeAll, describe, expect, it } from 'vitest';
import { createProject, type Project } from '@savig/engine';
import { setTextCharMeasurer, setTextOutliner } from '@savig/interaction';
import { addEllipse, addRect, addText, setBaseTransform, setKeyframe } from '../build';
import { createSymbol, groupObjects } from '../groups';
import { breakApart, distributeToLayers } from '../breakApart';
import { installNodeTextMetrics, resvgCharStarts, pathDToRings } from './textMetrics';
import { renderFrameRgba } from './render';

/** Mean absolute per-channel difference between two renders (0..255). */
function diff(a: Project, b: Project, time = 0): number {
  const x = renderFrameRgba(a, time);
  const y = renderFrameRgba(b, time);
  let sum = 0;
  for (let i = 0; i < x.pixels.length; i++) sum += Math.abs(x.pixels[i] - y.pixels[i]);
  return sum / x.pixels.length;
}

/** Fraction of pixels that differ by more than `tol` in any channel. */
function changed(a: Project, b: Project, time = 0, tol = 40): number {
  const x = renderFrameRgba(a, time);
  const y = renderFrameRgba(b, time);
  let n = 0;
  for (let i = 0; i < x.pixels.length; i += 4) {
    if (Math.max(...[0, 1, 2, 3].map((k) => Math.abs(x.pixels[i + k] - y.pixels[i + k]))) > tol) n++;
  }
  return n / (x.pixels.length / 4);
}

beforeAll(() => {
  setTextCharMeasurer(null);
  setTextOutliner(null);
  installNodeTextMetrics();
});

function base(): Project {
  return createProject({ width: 400, height: 300, duration: 2 });
}

describe('break apart (render parity)', () => {
  it('a transformed, half-transparent symbol instance becomes an identical editable group', () => {
    let p = base();
    p = addRect(p, { id: 'r', x: 40, y: 40, width: 80, height: 50, style: { fill: '#3366cc' } }).project;
    p = addEllipse(p, { id: 'e', x: 120, y: 70, width: 60, height: 40, style: { fill: '#cc3333' } }).project;
    p = setKeyframe(p, { objectId: 'e', property: 'x', time: 1, value: 200 });
    const sym = createSymbol(p, ['r', 'e'], { symbolId: 'sym', instanceId: 'inst', name: 'Badge' });
    p = setBaseTransform(sym.project, 'inst', { rotation: 20, scaleX: 1.2, scaleY: 0.8, opacity: 0.5 });
    const r = breakApart(p, ['inst']);
    expect(r.ids).toEqual(['inst']);
    const g = r.project.objects.find((o) => o.id === 'inst')!;
    expect(g.isGroup).toBe(true);
    const kids = r.project.objects.filter((o) => o.parentId === 'inst');
    expect(kids).toHaveLength(2);
    // Independent assets: editing the copy won't touch the symbol.
    const symbol = p.assets.find((a) => a.id === 'sym');
    if (symbol?.kind !== 'symbol') throw new Error('symbol');
    for (const k of kids) expect(symbol.objects.some((o) => o.assetId === k.assetId)).toBe(false);
    expect(diff(p, r.project, 0)).toBeLessThan(0.05);
    expect(diff(p, r.project, 1)).toBeLessThan(0.05); // the symbol's own animation still plays
  });

  it('a group ungroups in place', () => {
    let p = base();
    p = addRect(p, { id: 'a', x: 40, y: 40, width: 60, height: 60, style: { fill: '#226622' } }).project;
    p = addRect(p, { id: 'b', x: 140, y: 80, width: 60, height: 30, style: { fill: '#662222' } }).project;
    const g = groupObjects(p, ['a', 'b'], { id: 'g' });
    p = setBaseTransform(g.project, 'g', { rotation: 15, x: 20 });
    const r = breakApart(p, ['g']);
    expect(r.ids.sort()).toEqual(['a', 'b']);
    expect(r.project.objects.some((o) => o.id === 'g')).toBe(false);
    expect(diff(p, r.project)).toBeLessThan(0.05);
  });

  it('text splits into letters that stay where they were, then into outlines', () => {
    let p = base();
    p = addText(p, { id: 't', content: 'Hi Avo', x: 60, y: 100, fontSize: 48, fill: '#111111' }).project;
    p = setBaseTransform(p, 't', { rotation: 10 });
    const letters = breakApart(p, ['t']);
    expect(letters.ids).toHaveLength(5); // the space is dropped
    expect(letters.project.objects.map((o) => o.name)).toEqual(['H', 'i', 'A', 'v', 'o']);
    expect(changed(p, letters.project)).toBeLessThan(0.002);
    const shapes = breakApart(letters.project, letters.ids);
    expect(shapes.ids).toHaveLength(5);
    for (const id of shapes.ids) {
      const o = shapes.project.objects.find((x) => x.id === id)!;
      expect(shapes.project.assets.find((a) => a.id === o.assetId)?.kind).toBe('vector');
    }
    expect(changed(p, shapes.project)).toBeLessThan(0.004);
    // toShapes does both in one call.
    const direct = breakApart(p, ['t'], { toShapes: true });
    expect(direct.project.objects.every((o) => direct.project.assets.find((a) => a.id === o.assetId)?.kind === 'vector')).toBe(true);
  });

  it('centred and animated text keeps its look', () => {
    let p = base();
    p = addText(p, { id: 't', content: 'WAVE', x: 200, y: 120, fontSize: 40, fill: '#204080', textAnchor: 'middle' }).project;
    p = setKeyframe(p, { objectId: 't', property: 'rotation', time: 0, value: 0 });
    p = setKeyframe(p, { objectId: 't', property: 'rotation', time: 1, value: 45 });
    const r = breakApart(p, ['t']);
    expect(r.ids).toHaveLength(4);
    expect(changed(p, r.project, 0)).toBeLessThan(0.002);
    expect(changed(p, r.project, 0.5)).toBeLessThan(0.002);
  });

  it('reports what it skips and fails loud when nothing breaks', () => {
    let p = base();
    p = addRect(p, { id: 'r', x: 0, y: 0, width: 10, height: 10 }).project;
    expect(() => breakApart(p, ['r'])).toThrow(/already a shape/);
    expect(() => breakApart(p, ['nope'])).toThrow(/no object/);
  });
});

describe('distribute to layers', () => {
  it('moves a rotated group\'s children to the top level without moving them on screen', () => {
    let p = base();
    p = addRect(p, { id: 'a', x: 40, y: 40, width: 60, height: 60, style: { fill: '#226622' } }).project;
    p = addRect(p, { id: 'b', x: 140, y: 80, width: 60, height: 30, style: { fill: '#662222' } }).project;
    p = addRect(p, { id: 'c', x: 250, y: 150, width: 40, height: 40, style: { fill: '#222266' } }).project;
    const g = groupObjects(p, ['a', 'b'], { id: 'g' });
    p = setBaseTransform(g.project, 'g', { rotation: -12, y: 10 });
    const r = distributeToLayers(p, ['g']);
    expect(r.ids).toEqual(['a', 'b']);
    expect(r.project.objects.every((o) => !o.parentId)).toBe(true);
    expect(r.project.objects.some((o) => o.id === 'g')).toBe(false);
    // Stacking: the children land where the group was, in their old order.
    const z = (id: string) => r.project.objects.find((o) => o.id === id)!.zOrder;
    expect(z('a')).toBe(z('b') - 1);
    expect(z('a')).toBeGreaterThan(z('c')); // the group was drawn above c
    expect(diff(p, r.project)).toBeLessThan(0.05);
  });

  it('names broken-apart symbol copies after their symbol', () => {
    let p = base();
    p = addRect(p, { id: 'r', x: 40, y: 40, width: 20, height: 20 }).project;
    const s1 = createSymbol(p, ['r'], { symbolId: 'leaf', instanceId: 'leafInst', name: 'Leaf' });
    p = s1.project;
    const outer = createSymbol(p, ['leafInst'], { symbolId: 'tree', instanceId: 'treeInst', name: 'Tree' });
    const broken = breakApart(outer.project, ['treeInst']);
    const child = broken.project.objects.find((o) => o.parentId === 'treeInst')!;
    const r = distributeToLayers(broken.project, [child.id]);
    const moved = r.project.objects.find((o) => o.id === child.id)!;
    expect(moved.parentId).toBeUndefined();
    expect(moved.name).toBe('Leaf');
    expect(r.project.objects.some((o) => o.id === 'treeInst')).toBe(false); // the emptied group goes too
  });
});

describe('text metrics', () => {
  it('gives one start per character plus the end, increasing', () => {
    const s = resvgCharStarts({ content: 'Hello', fontSize: 30 })!;
    expect(s).toHaveLength(6);
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    const mid = resvgCharStarts({ content: 'Hello', fontSize: 30, textAnchor: 'middle' })!;
    expect(mid[0]).toBeCloseTo(-s[5] / 2, 0);
  });

  it('turns path data into rings', () => {
    const rings = pathDToRings('M0 0 L10 0 Q10 10 0 10 Z M20 20 L30 20 L30 30 Z');
    expect(rings).toHaveLength(2);
    expect(rings[0].closed).toBe(true);
    expect(rings[0].nodes[1].out).toBeDefined();
  });
});
