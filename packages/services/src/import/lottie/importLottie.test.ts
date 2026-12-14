import { describe, expect, it } from 'vitest';
import { sampleObject, type SceneObject, type VectorAsset } from '@savig/engine';
import { importLottie } from './importLottie';
import { LottieImportError } from '../../errors';

const ease = { o: { x: [0.42], y: [0] }, i: { x: [0.58], y: [1] } };

/** A minimal composition around some layers. */
function comp(layers: unknown[], extra: Record<string, unknown> = {}) {
  return { v: '5.7.0', fr: 30, ip: 0, op: 60, w: 400, h: 300, nm: 'Test', ddd: 0, assets: [], layers, ...extra };
}

/** An identity layer transform, with overrides. */
function ks(over: Record<string, unknown> = {}) {
  return {
    a: { a: 0, k: [0, 0, 0] },
    p: { a: 0, k: [0, 0, 0] },
    s: { a: 0, k: [100, 100, 100] },
    r: { a: 0, k: 0 },
    o: { a: 0, k: 100 },
    ...over,
  };
}

function shapeLayer(shapes: unknown[], over: Record<string, unknown> = {}) {
  return { ddd: 0, ind: 1, ty: 4, nm: 'Shape Layer', sr: 1, ks: ks(), ao: 0, shapes, ip: 0, op: 60, st: 0, bm: 0, ...over };
}

const fill = (c = [1, 0, 0, 1], o = 100) => ({ ty: 'fl', c: { a: 0, k: c }, o: { a: 0, k: o }, r: 1 });
const stroke = (c = [0, 0, 1, 1], w = 4) => ({ ty: 'st', c: { a: 0, k: c }, o: { a: 0, k: 100 }, w: { a: 0, k: w }, lc: 2, lj: 1 });
const rect = (p = [0, 0], s = [100, 50]) => ({ ty: 'rc', p: { a: 0, k: p }, s: { a: 0, k: s }, r: { a: 0, k: 0 } });
const groupTr = (over: Record<string, unknown> = {}) => ({ ty: 'tr', ...ks(over) });

function leaves(objects: SceneObject[]): SceneObject[] {
  return objects.filter((o) => !o.isGroup);
}


describe('importLottie: the file', () => {
  it('refuses what is not a Lottie animation', () => {
    expect(() => importLottie('not json')).toThrow(LottieImportError);
    expect(() => importLottie({ w: 10, h: 10 })).toThrow(/no layers/);
    expect(() => importLottie({ layers: [] })).toThrow(/width or height/);
  });

  it('maps the composition to the project meta', () => {
    const { project } = importLottie(comp([], { fr: 24, ip: 0, op: 48, w: 512, h: 256, nm: 'Hero' }));
    expect(project.meta).toMatchObject({ name: 'Hero', width: 512, height: 256, fps: 24, duration: 2, durationMode: 'manual', loop: true });
    expect(project.objects).toEqual([]);
  });

  it('gives every object a prefixed id and its asset', () => {
    const { project } = importLottie(comp([shapeLayer([rect(), fill()])]), { idPrefix: 'x-' });
    for (const o of project.objects) expect(o.id.startsWith('x-')).toBe(true);
    for (const o of leaves(project.objects)) expect(project.assets.some((a) => a.id === o.assetId)).toBe(true);
  });
});

describe('importLottie: layer transforms', () => {
  it('turns a static anchor into the group pivot and position into x - anchor', () => {
    const layer = shapeLayer([rect(), fill()], { ks: ks({ a: { a: 0, k: [10, 20, 0] }, p: { a: 0, k: [200, 150, 0] }, r: { a: 0, k: 30 }, s: { a: 0, k: [50, 200, 100] }, o: { a: 0, k: 80 } }) });
    const { project } = importLottie(comp([layer]));
    const g = project.objects.find((o) => o.isGroup)!;
    expect(g.anchorX).toBe(10);
    expect(g.anchorY).toBe(20);
    expect(g.base).toMatchObject({ x: 190, y: 130, rotation: 30, scaleX: 0.5, scaleY: 2, opacity: 1 });
    // Savig groups don't fade their contents, so the layer opacity moves onto the shapes.
    expect(leaves(project.objects)[0].base.opacity).toBeCloseTo(0.8);
  });

  it('keeps bezier eases, holds and raw rotation on animated channels', () => {
    const layer = shapeLayer([rect(), fill()], {
      ks: ks({
        p: { a: 1, k: [{ t: 0, s: [0, 0, 0], ...ease }, { t: 30, s: [100, 0, 0], h: 1 }, { t: 45, s: [100, 50, 0] }] },
        r: { a: 1, k: [{ t: 0, s: [0], ...ease }, { t: 60, s: [720] }] },
      }),
    });
    const { project } = importLottie(comp([layer]));
    const g = project.objects.find((o) => o.isGroup)!;
    expect(g.tracks.x![0]).toMatchObject({ time: 0, value: 0, easing: { type: 'cubicBezier', p1: 0.42, p2: 0, p3: 0.58, p4: 1 } });
    // The hold adds a key just before the next one with the held value.
    const xs = g.tracks.x!.map((k) => [Math.round(k.time * 1e4) / 1e4, k.value]);
    expect(xs).toEqual([[0, 0], [1, 100], [1.4999, 100], [1.5, 100]]);
    const ys = g.tracks.y!.map((k) => k.value);
    expect(ys).toEqual([0, 0, 0, 50]);
    expect(g.tracks.rotation!.every((k) => k.rotationMode === 'raw')).toBe(true);
    expect(g.tracks.rotation![1].value).toBe(720);
    // Sampled mid-hold the layer stays put.
    expect(sampleObject(g, 1.3).y).toBe(0);
  });

  it('reads the pre-5.5 key form with an end value and no last s', () => {
    const layer = shapeLayer([rect(), fill()], {
      ks: ks({ o: { a: 1, k: [{ t: 0, s: [0], e: [100], ...ease }, { t: 30 }] } }),
    });
    const { project } = importLottie(comp([layer]));
    const leaf = leaves(project.objects)[0];
    expect(leaf.tracks.opacity!.map((k) => k.value)).toEqual([0, 1]);
  });

  it('reads split position', () => {
    const layer = shapeLayer([rect(), fill()], {
      ks: ks({ p: { s: true, x: { a: 1, k: [{ t: 0, s: [0], ...ease }, { t: 30, s: [300] }] }, y: { a: 0, k: 40 } } }),
    });
    const g = importLottie(comp([layer])).project.objects.find((o) => o.isGroup)!;
    expect(g.tracks.x!.map((k) => k.value)).toEqual([0, 300]);
    expect(g.base.y).toBe(40);
  });

  it('turns a curved position into a motion path paced along its length', () => {
    const layer = shapeLayer([rect(), fill()], {
      ao: 1,
      ks: ks({
        a: { a: 0, k: [0, 0, 0] },
        p: { a: 1, k: [{ t: 0, s: [0, 0, 0], to: [50, -50, 0], ti: [-50, -50, 0], ...ease }, { t: 30, s: [200, 0, 0], to: [0, 0, 0], ti: [0, 0, 0] }, { t: 60, s: [200, 100, 0] }] },
      }),
    });
    const g = importLottie(comp([layer])).project.objects.find((o) => o.isGroup)!;
    expect(g.motionPath).toBeDefined();
    expect(g.motionPath!.orient).toBe(true);
    const nodes = g.motionPath!.path.nodes;
    expect(nodes.map((n) => n.anchor)).toEqual([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }]);
    expect(nodes[0].out).toEqual({ x: 50, y: -50 });
    expect(nodes[1].in).toEqual({ x: -50, y: -50 });
    const prog = g.motionPath!.progress;
    expect(prog[0].value).toBe(0);
    expect(prog[2].value).toBe(1);
    expect(prog[1].value).toBeGreaterThan(0.6); // the arc is longer than the straight 100 px leg
    expect(prog[0].easing).toMatchObject({ type: 'cubicBezier' });
    // The arc bulges upward between the first two keys.
    expect(sampleObject(g, 0.5).y).toBeLessThan(-10);
  });

  it('moves an animated anchor with an inner group', () => {
    const layer = shapeLayer([rect(), fill()], {
      ks: ks({ a: { a: 1, k: [{ t: 0, s: [0, 0, 0] }, { t: 30, s: [40, 0, 0] }] }, p: { a: 0, k: [100, 100, 0] } }),
    });
    const groups = importLottie(comp([layer])).project.objects.filter((o) => o.isGroup);
    expect(groups).toHaveLength(2);
    const [outer, inner] = groups;
    expect(inner.parentId).toBe(outer.id);
    expect(outer.base).toMatchObject({ x: 100, y: 100 });
    expect(inner.tracks.x!.map((k) => k.value)).toEqual([-0, -40]);
  });

  it('shows a layer only between its in and out points', () => {
    const layer = shapeLayer([rect(), fill()], { ip: 15, op: 45, ks: ks({ o: { a: 0, k: 50 } }) });
    const leaf = leaves(importLottie(comp([layer])).project.objects)[0];
    expect(sampleObject(leaf, 0.2).opacity).toBe(0);
    expect(sampleObject(leaf, 1).opacity).toBe(0.5);
    expect(sampleObject(leaf, 1.6).opacity).toBe(0);
  });

  it('wraps a layer whose opacity animates in a group for its in and out points', () => {
    const layer = shapeLayer([rect(), fill()], { ip: 15, ks: ks({ o: { a: 1, k: [{ t: 0, s: [0] }, { t: 60, s: [100] }] } }) });
    const { objects } = importLottie(comp([layer])).project;
    const groups = objects.filter((o) => o.isGroup);
    expect(groups).toHaveLength(2);
    expect(groups[0].name).toMatch(/in\/out/);
    const leaf = leaves(objects)[0];
    expect(sampleObject(leaf, 0.3).opacity).toBe(0);
    expect(sampleObject(leaf, 1).opacity).toBeCloseTo(0.5, 2);
  });

  it('carries the blend mode and drops a layer that is never on screen', () => {
    const { project } = importLottie(comp([shapeLayer([rect(), fill()], { bm: 1 }), shapeLayer([rect(), fill()], { ip: 70, op: 90 })]));
    expect(project.objects.filter((o) => o.isGroup)).toHaveLength(1);
    expect(project.objects.find((o) => o.isGroup)!.blendMode).toBe('multiply');
  });

  it('stacks layers top first, as Lottie lists them', () => {
    const top = shapeLayer([rect(), fill([1, 0, 0, 1])], { nm: 'Top' });
    const bottom = shapeLayer([rect(), fill([0, 1, 0, 1])], { nm: 'Bottom' });
    const { project } = importLottie(comp([top, bottom]));
    const z = (name: string) => project.objects.find((o) => o.name === name)!.zOrder;
    expect(z('Top')).toBeGreaterThan(z('Bottom'));
  });
});

describe('importLottie: shapes', () => {
  it('merges a stroke listed above a fill into one rectangle object', () => {
    const { project } = importLottie(comp([shapeLayer([{ ty: 'gr', nm: 'Box', it: [rect([50, 25], [100, 50]), stroke(), fill(), groupTr()] }])]));
    const shapes = leaves(project.objects);
    expect(shapes).toHaveLength(1);
    const asset = project.assets.find((a) => a.id === shapes[0].assetId) as VectorAsset;
    expect(asset.shapeType).toBe('rect');
    expect(asset.style).toMatchObject({ fill: '#ff0000', stroke: '#0000ff', strokeWidth: 4, strokeLinecap: 'round' });
    expect(shapes[0].shapeBase).toEqual({ width: 100, height: 50 });
    expect(shapes[0].base).toMatchObject({ x: 0, y: 0 });
  });

  it('keeps a fill listed above a stroke as two objects, fill on top', () => {
    const { project } = importLottie(comp([shapeLayer([rect(), fill(), stroke()])]));
    const shapes = leaves(project.objects).sort((a, b) => b.zOrder - a.zOrder);
    const style = (o: SceneObject) => (project.assets.find((a) => a.id === o.assetId) as VectorAsset).style;
    expect(shapes).toHaveLength(2);
    expect(style(shapes[0]).fill).toBe('#ff0000');
    expect(style(shapes[1]).stroke).toBe('#0000ff');
  });

  it('turns paint opacity into object opacity', () => {
    const { project } = importLottie(comp([shapeLayer([rect(), fill([0, 0, 0, 1], 40)])]));
    expect(leaves(project.objects)[0].base.opacity).toBeCloseTo(0.4);
  });

  it('shares one object between the rings of a static run, so holes stay holes', () => {
    const square = (x: number, s: number) => ({
      ty: 'sh',
      ks: { a: 0, k: { c: true, v: [[x, x], [x + s, x], [x + s, x + s], [x, x + s]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]] } },
    });
    const { project } = importLottie(comp([shapeLayer([square(0, 100), square(25, 50), fill()])]));
    const shapes = leaves(project.objects);
    expect(shapes).toHaveLength(1);
    const asset = project.assets.find((a) => a.id === shapes[0].assetId) as VectorAsset;
    expect(asset.shapeType).toBe('path');
    expect(asset.compoundRings).toHaveLength(1);
  });

  it('animates a path outline as shape keys', () => {
    const tri = (y: number) => ({ c: true, v: [[0, 0], [100, 0], [50, y]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]] });
    const sh = { ty: 'sh', ks: { a: 1, k: [{ t: 0, s: [tri(50)], ...ease }, { t: 30, s: [tri(100)] }] } };
    const { project } = importLottie(comp([shapeLayer([sh, fill()])]));
    const o = leaves(project.objects)[0];
    expect(o.shapeTrack).toHaveLength(2);
    expect(o.shapeTrack![1].time).toBe(1);
    expect(o.shapeTrack![1].path.nodes[2].anchor).toEqual({ x: 50, y: 100 });
    expect(o.shapeTrack![0].easing).toMatchObject({ type: 'cubicBezier' });
  });

  it('keeps path handles as node offsets', () => {
    const sh = { ty: 'sh', ks: { a: 0, k: { c: false, v: [[0, 0], [100, 0]], i: [[0, 0], [-30, 40]], o: [[30, 40], [0, 0]] } } };
    const { project } = importLottie(comp([shapeLayer([sh, stroke()])]));
    const asset = project.assets.find((a) => a.id === leaves(project.objects)[0].assetId) as VectorAsset;
    expect(asset.path!.nodes).toEqual([{ anchor: { x: 0, y: 0 }, out: { x: 30, y: 40 } }, { anchor: { x: 100, y: 0 }, in: { x: -30, y: 40 } }]);
    expect(asset.path!.closed).toBe(false);
  });

  it('places an animated ellipse by its centre minus its radius', () => {
    const el = { ty: 'el', p: { a: 1, k: [{ t: 0, s: [100, 100] }, { t: 30, s: [200, 100] }] }, s: { a: 0, k: [40, 20] } };
    const { project } = importLottie(comp([shapeLayer([el, fill()])]));
    const o = leaves(project.objects)[0];
    expect(o.shapeBase).toEqual({ radiusX: 20, radiusY: 10 });
    expect(o.tracks.x!.map((k) => k.value)).toEqual([80, 180]);
    expect(o.base.y).toBe(90);
  });

  it('turns a polystar into a path', () => {
    const sr = { ty: 'sr', sy: 1, p: { a: 0, k: [0, 0] }, pt: { a: 0, k: 5 }, or: { a: 0, k: 50 }, ir: { a: 0, k: 20 }, r: { a: 0, k: 0 }, os: { a: 0, k: 0 }, is: { a: 0, k: 0 } };
    const { project } = importLottie(comp([shapeLayer([sr, fill()])]));
    const asset = project.assets.find((a) => a.id === leaves(project.objects)[0].assetId) as VectorAsset;
    expect(asset.path!.nodes).toHaveLength(10);
    expect(asset.path!.nodes[0].anchor.x).toBeCloseTo(0);
    expect(asset.path!.nodes[0].anchor.y).toBeCloseTo(-50);
  });

  it('nests shape groups with their transforms', () => {
    const inner = { ty: 'gr', nm: 'Inner', it: [rect(), fill(), groupTr({ p: { a: 0, k: [30, 0] }, r: { a: 0, k: 45 } })] };
    const outer = { ty: 'gr', nm: 'Outer', it: [inner, groupTr({ p: { a: 0, k: [100, 0] } })] };
    const { project } = importLottie(comp([shapeLayer([outer])]));
    const byName = (n: string) => project.objects.find((o) => o.name === n)!;
    expect(byName('Inner').parentId).toBe(byName('Outer').id);
    expect(byName('Inner').base.rotation).toBe(45);
    expect(byName('Outer').base.x).toBe(100);
  });

  it('paints shapes inside a nested group with the outer fill', () => {
    const inner = { ty: 'gr', nm: 'Inner', it: [rect(), groupTr()] };
    const { project } = importLottie(comp([shapeLayer([inner, fill([0, 1, 0, 1])])]));
    const shapes = leaves(project.objects);
    expect(shapes).toHaveLength(1);
    expect((project.assets.find((a) => a.id === shapes[0].assetId) as VectorAsset).style.fill).toBe('#00ff00');
  });

  it('draws nothing for geometry without paint', () => {
    const { project } = importLottie(comp([shapeLayer([rect()])]));
    expect(project.objects).toEqual([]);
  });

  it('imports trim paths onto strokes', () => {
    const tm = { ty: 'tm', s: { a: 0, k: 0 }, e: { a: 1, k: [{ t: 0, s: [0] }, { t: 30, s: [100] }] }, o: { a: 0, k: 90 }, m: 1 };
    const { project } = importLottie(comp([shapeLayer([rect(), stroke(), tm])]));
    const o = leaves(project.objects)[0];
    expect(o.trim).toMatchObject({ start: 0, end: 0, offset: 0.25 });
    expect(o.trim!.endTrack!.map((k) => k.value)).toEqual([0, 1]);
  });

  it('imports animated colors as color keys', () => {
    const fl = { ty: 'fl', c: { a: 1, k: [{ t: 0, s: [1, 0, 0, 1], ...ease }, { t: 30, s: [0, 0, 1, 1] }] }, o: { a: 0, k: 100 } };
    const { project } = importLottie(comp([shapeLayer([rect(), fl])]));
    const o = leaves(project.objects)[0];
    expect(o.colorTracks!.fill!.map((k) => k.value)).toEqual(['#ff0000', '#0000ff']);
    expect(o.colorTracks!.fill![0].easing).toMatchObject({ type: 'cubicBezier' });
  });

  it('converts gradient fills into box units with stop opacities', () => {
    const gf = {
      ty: 'gf', t: 1, o: { a: 0, k: 100 },
      s: { a: 0, k: [-50, 0] }, e: { a: 0, k: [50, 0] },
      g: { p: 2, k: { a: 0, k: [0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0.5] } },
    };
    const { project } = importLottie(comp([shapeLayer([rect([0, 0], [100, 50]), gf])]));
    const asset = project.assets.find((a) => a.id === leaves(project.objects)[0].assetId) as VectorAsset;
    expect(asset.style.fillGradient).toEqual({
      type: 'linear', x1: 0, y1: 0.5, x2: 1, y2: 0.5,
      stops: [{ offset: 0, color: '#ff0000' }, { offset: 1, color: '#0000ff', opacity: 0.5 }],
    });
  });

  it('normalizes dashes by the path length', () => {
    const st = { ...stroke(), d: [{ n: 'd', v: { a: 0, k: 30 } }, { n: 'g', v: { a: 0, k: 10 } }, { n: 'o', v: { a: 0, k: 15 } }] };
    const { project } = importLottie(comp([shapeLayer([rect([0, 0], [100, 50]), st])]));
    const asset = project.assets.find((a) => a.id === leaves(project.objects)[0].assetId) as VectorAsset;
    expect(asset.style.strokeDasharray).toEqual([0.1, 10 / 300]);
    expect(asset.style.strokeDashoffset).toBeCloseTo(0.05);
  });

  it('imports solid layers as rectangles', () => {
    const solid = { ddd: 0, ind: 1, ty: 1, nm: 'BG', sr: 1, ks: ks(), sc: '#336699', sw: 400, sh: 300, ip: 0, op: 60, st: 0, bm: 0 };
    const { project } = importLottie(comp([solid]));
    const o = leaves(project.objects)[0];
    expect(o.shapeBase).toEqual({ width: 400, height: 300 });
    expect((project.assets.find((a) => a.id === o.assetId) as VectorAsset).style.fill).toBe('#336699');
  });
});

describe('importLottie: what it leaves out', () => {
  it('names each unsupported feature once', () => {
    const { warnings } = importLottie(
      comp([
        shapeLayer([rect(), fill(), { ty: 'rp' }], { ef: [{}] }),
        shapeLayer([rect(), fill(), { ty: 'rp' }]),
        { ty: 5, nm: 'Title', ks: ks(), ip: 0, op: 60 },
      ]),
    );
    expect(warnings.filter((w) => /Repeaters/.test(w))).toHaveLength(1);
    expect(warnings.some((w) => /effects/.test(w))).toBe(true);
    expect(warnings.some((w) => /Text layers/.test(w))).toBe(true);
  });

  it('survives hostile values', () => {
    const bad = shapeLayer([{ ty: 'rc', p: { a: 0, k: ['x', null] }, s: { a: 1, k: [{ t: 'nope', s: [NaN, 5] }] } }, { ty: 'fl', c: { a: 0, k: 'red' } }], {
      ks: { p: { a: 1, k: [{ t: 0 }, null, 5] }, r: 'x' },
    });
    const { project } = importLottie(comp([bad, null, 7, { ty: 4 }]));
    for (const o of project.objects) {
      for (const v of Object.values(o.base)) expect(Number.isFinite(v)).toBe(true);
    }
  });

});
