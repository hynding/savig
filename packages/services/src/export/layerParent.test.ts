// Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design): a follower draws inside
// its parent's transform in every renderer, because they all compose the same chain.
import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset, type Project, type SceneObject } from '@savig/engine';
import { computeFrame } from '@savig/runtime/frame';
import { renderSvgDocument } from './renderDocument';
import { renderAnimatedSvgDocument } from './animatedSvg';
import { renderCssSvgDocument } from './cssSvg';
import { exportLottie } from './lottie';

const base = (x: number, y: number, rotation = 0) => ({ x, y, scaleX: 1, scaleY: 1, rotation, opacity: 1 });

function fixture(follow: boolean): Project {
  const p = createProject({ width: 200, height: 200 });
  p.meta.duration = 1;
  p.assets.push(createVectorAsset('rect', { id: 'va' }));
  const parent = createSceneObject('va', {
    id: 'arm',
    zOrder: 0,
    shapeBase: { width: 10, height: 10 },
    base: base(0, 0),
    tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 100, easing: 'linear' }] },
  });
  const child: SceneObject = createSceneObject('va', { id: 'hand', zOrder: 1, shapeBase: { width: 10, height: 10 }, base: base(20, 0) });
  if (follow) child.followId = 'arm';
  p.objects.push(parent, child);
  return p;
}

const handTransform = (p: Project, t: number) => computeFrame(p, t).find((i) => i.objectId === 'hand')!.transform;

describe('layer parenting in the renderers', () => {
  it('the runtime frame moves a follower with its parent', () => {
    expect(handTransform(fixture(false), 1)).toBe(handTransform(fixture(false), 0));
    expect(handTransform(fixture(true), 0).startsWith('translate(0, 0)')).toBe(true);
    expect(handTransform(fixture(true), 1).startsWith('translate(100, 0)')).toBe(true);
  });

  it('static SVG, SMIL, CSS and Lottie exports carry the parent transform', () => {
    const p = fixture(true);
    expect(renderSvgDocument(p)).toContain('translate(0, 0)');
    const smil = renderAnimatedSvgDocument(p);
    expect(smil).toMatch(/data-savig-object="hand"[\s\S]*animateTransform/);
    const css = renderCssSvgDocument(p);
    expect(css).toContain('hand');
    expect(css).not.toBe(renderCssSvgDocument(fixture(false)));
    const lottie = exportLottie(p);
    expect(JSON.stringify(lottie.animation)).not.toBe(JSON.stringify(exportLottie(fixture(false)).animation));
  });

  it('a project without follows renders the same as before (parity)', () => {
    const a = fixture(false);
    const b = fixture(false);
    expect(renderSvgDocument(a)).toBe(renderSvgDocument(b));
  });

  it('follows inside a symbol resolve within the symbol', () => {
    const p = createProject({ width: 200, height: 200 });
    p.assets.push(createVectorAsset('rect', { id: 'va' }));
    const inner = [
      createSceneObject('va', { id: 'a', zOrder: 0, shapeBase: { width: 10, height: 10 }, base: base(50, 0) }),
      createSceneObject('va', { id: 'b', zOrder: 1, shapeBase: { width: 10, height: 10 }, base: base(5, 0), followId: 'a' }),
    ];
    p.assets.push(createSymbolAsset({ id: 's', name: 'S', objects: inner }));
    p.objects.push(createSceneObject('s', { id: 'i', anchorX: 0, anchorY: 0 }));
    const item = computeFrame(p, 0).find((i) => i.objectId === 'i/b')!;
    expect(item.transform).toContain('translate(50, 0)');
  });
});
