import { describe, it, expect } from 'vitest';
import { createProject, type Project } from '@savig/engine';
import { addEllipse, addRect, setBaseTransform } from './build';
import { createSymbol, groupObjects, placeInstance, ungroupObjects, withSymbol } from './groups';
import { compileShort, decompileProject, type ShortDoc } from './dsl';
import { renderFrameSvg } from './node/render';

function twoShapes(): Project {
  let p = createProject();
  p = addRect(p, { id: 'a', x: 0, y: 0, width: 20, height: 20 }).project;
  p = addEllipse(p, { id: 'b', x: 40, y: 0, width: 20, height: 20 }).project;
  return p;
}

describe('core/groups', () => {
  it('groupObjects anchors at the bbox centre, stacks on top and changes nothing visible', () => {
    const p = twoShapes();
    const r = groupObjects(p, ['a', 'b'], { id: 'g', name: 'Pair' });
    const g = r.project.objects.find((o) => o.id === 'g')!;
    expect(g).toMatchObject({ isGroup: true, name: 'Pair', anchorX: 30, anchorY: 10 });
    expect(g.zOrder).toBeGreaterThan(Math.max(...p.objects.map((o) => o.zOrder)));
    expect(r.project.objects.filter((o) => o.parentId === 'g').map((o) => o.id)).toEqual(['a', 'b']);
    expect(renderFrameSvg(r.project, 0)).toContain('data-savig-object="a"');
  });

  it('groupObjects refuses children, unknown ids and taken ids', () => {
    const p = groupObjects(twoShapes(), ['a', 'b'], { id: 'g' }).project;
    expect(() => groupObjects(p, ['a'])).toThrow(/inside a group/);
    expect(() => groupObjects(p, ['zz'])).toThrow(/no object/);
    expect(() => groupObjects(p, ['g'], { id: 'g' })).toThrow(/taken/);
    expect(() => groupObjects(p, [])).toThrow(/at least one/);
  });

  it('ungroupObjects bakes the group transform into the children', () => {
    let p = groupObjects(twoShapes(), ['a', 'b'], { id: 'g' }).project;
    p = setBaseTransform(p, 'g', { x: 100, y: 5 });
    const r = ungroupObjects(p, ['g']);
    expect(r.ids).toEqual(['a', 'b']);
    expect(r.project.objects.some((o) => o.id === 'g')).toBe(false);
    const a = r.project.objects.find((o) => o.id === 'a')!;
    expect(a.parentId).toBeUndefined();
    expect([a.base.x, a.base.y]).toEqual([100, 5]);
    expect(() => ungroupObjects(r.project, ['a'])).toThrow(/not a group/);
  });

  it('nested groups dissolved together free their leaves to the root', () => {
    let p = groupObjects(twoShapes(), ['a'], { id: 'inner' }).project;
    p = groupObjects(p, ['inner', 'b'], { id: 'outer' }).project;
    const r = ungroupObjects(p, ['outer', 'inner']);
    expect(r.project.objects.map((o) => [o.id, o.parentId ?? null])).toEqual([['a', null], ['b', null]]);
  });

  it('createSymbol moves members into the library and leaves an identity instance', () => {
    const p = twoShapes();
    const r = createSymbol(p, ['a', 'b'], { symbolId: 'sym', instanceId: 'inst', name: 'Pair' });
    const sym = r.project.assets.find((x) => x.id === 'sym')!;
    expect(sym.kind === 'symbol' && sym.objects.map((o) => o.id)).toEqual(['a', 'b']);
    expect(sym.kind === 'symbol' && [sym.width, sym.height]).toEqual([60, 20]);
    expect(r.project.objects.map((o) => o.id)).toEqual(['inst']);
    expect(r.project.objects[0]).toMatchObject({ anchorX: 30, anchorY: 10, base: { x: 0, y: 0 } });
    const btn = createSymbol(p, ['a'], { button: true });
    expect(btn.project.assets.find((x) => x.id === btn.symbolId)).toMatchObject({ button: true, name: 'Button' });
  });

  it('placeInstance centres the content at x/y and refuses self-containment', () => {
    const s = createSymbol(twoShapes(), ['a', 'b'], { symbolId: 'sym', instanceId: 'i1' }).project;
    const r = placeInstance(s, 'sym', { id: 'i2', x: 200, y: 100 });
    const i2 = r.project.objects.find((o) => o.id === 'i2')!;
    expect([i2.base.x + i2.anchorX, i2.base.y + i2.anchorY]).toEqual([200, 100]);
    expect(() => placeInstance(s, 'nope')).toThrow(/no symbol/);
    expect(() => withSymbol(s, 'sym', (v) => placeInstance(v, 'sym', { insideSymbolId: 'sym' }))).toThrow(/contain itself/);
  });

  it('withSymbol edits the symbol contents for every instance', () => {
    const s = createSymbol(twoShapes(), ['a', 'b'], { symbolId: 'sym', instanceId: 'i1' }).project;
    const r = withSymbol(s, 'sym', (v) => addRect(v, { id: 'c', x: 0, y: 30, width: 5, height: 5 }));
    const sym = r.project.assets.find((x) => x.id === 'sym')!;
    expect(sym.kind === 'symbol' && sym.objects.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(r.project.assets.some((x) => x.id === 'c-asset')).toBe(true);
    expect(r.project.objects.map((o) => o.id)).toEqual(['i1']);
  });
});

describe('core/dsl groups and symbols', () => {
  const doc: ShortDoc = {
    meta: { name: 'Kit', width: 400, height: 200, fps: 24 },
    symbols: [
      { id: 'eye', name: 'Eye', objects: [{ type: 'ellipse', id: 'ball', x: 0, y: 0, width: 10, height: 10, style: { fill: '#fff' } }] },
      {
        id: 'face',
        name: 'Face',
        objects: [
          { type: 'rect', id: 'skin', x: 0, y: 0, width: 60, height: 60, style: { fill: '#fc9' } },
          { type: 'instance', symbol: 'eye', id: 'eyeL', x: 20, y: 20 },
          { type: 'instance', symbol: 'eye', id: 'eyeR', x: 40, y: 20 },
        ],
      },
    ],
    objects: [
      {
        type: 'group',
        id: 'hero',
        name: 'Hero',
        base: { x: 50 },
        animate: { rotation: [{ t: 0, value: 0 }, { t: 1, value: 10 }] },
        children: [
          { type: 'instance', symbol: 'face', id: 'head', x: 100, y: 60 },
          { type: 'rect', id: 'body', x: 80, y: 95, width: 40, height: 60 },
        ],
      },
      { type: 'instance', symbol: 'face', id: 'twin', base: { x: 200, scaleX: 0.5 } },
    ],
  };

  it('compiles symbols, nested instances and groups', () => {
    const p = compileShort(doc);
    const face = p.assets.find((a) => a.id === 'face')!;
    expect(face.kind === 'symbol' && face.objects.map((o) => o.id)).toEqual(['skin', 'eyeL', 'eyeR']);
    const hero = p.objects.find((o) => o.id === 'hero')!;
    expect(hero).toMatchObject({ isGroup: true, name: 'Hero', base: { x: 50 } });
    expect(hero.tracks.rotation).toHaveLength(2);
    expect(p.objects.filter((o) => o.parentId === 'hero').map((o) => o.id)).toEqual(['head', 'body']);
    const head = p.objects.find((o) => o.id === 'head')!;
    expect([head.base.x + head.anchorX, head.base.y + head.anchorY]).toEqual([100, 60]);
    expect(renderFrameSvg(p, 0)).toMatch(/data-savig-object="[^"]*eyeL\/ball"/);
  });

  it('round-trips through decompile', () => {
    const p = compileShort(doc);
    const back = decompileProject(p);
    expect(back.symbols!.map((s) => s.id)).toEqual(['eye', 'face']);
    expect(back.objects!.map((o) => `${o.type}:${o.id}`)).toEqual(['group:hero', 'instance:twin']);
    const again = compileShort(back);
    expect(decompileProject(again)).toEqual(back);
    expect(renderFrameSvg(again, 0.5)).toEqual(renderFrameSvg(p, 0.5));
  });

  it('decompiles symbols in dependency order and keeps button symbols', () => {
    const p = compileShort({ ...doc, symbols: [...doc.symbols!].map((s) => (s.id === 'eye' ? { ...s, button: true } : s)) });
    const reordered = { ...p, assets: [...p.assets].reverse() };
    const back = decompileProject(reordered);
    expect(back.symbols!.map((s) => s.id)).toEqual(['face', 'eye'].reverse());
    expect(back.symbols!.find((s) => s.id === 'eye')!.button).toBe(true);
  });

  it('fails loud on bad symbol docs', () => {
    expect(() => compileShort({ symbols: [{ id: '', objects: [] }], objects: [] })).toThrow(/needs an id/);
    expect(() => compileShort({ objects: [{ type: 'instance', symbol: 'ghost' }] })).toThrow(/no symbol/);
    expect(() => compileShort({ objects: [{ type: 'group', children: [] }] })).toThrow(/non-empty children/);
    expect(() =>
      compileShort({ symbols: [{ id: 'a', objects: [{ type: 'instance', symbol: 'b' }] }, { id: 'b', objects: [] }], objects: [] }),
    ).toThrow(/no symbol with id "b"/);
  });

  it('a multi-scene doc shares the library across scenes', () => {
    const p = compileShort({
      symbols: doc.symbols,
      scenes: [
        { duration: 1, objects: [{ type: 'instance', symbol: 'face', id: 's1' }] },
        { duration: 1, objects: [{ type: 'instance', symbol: 'eye', id: 's2' }] },
      ],
    });
    expect(p.scenes!.map((s) => s.objects.map((o) => o.assetId))).toEqual([['face'], ['eye']]);
    expect(decompileProject(p).symbols).toHaveLength(2);
  });
});
