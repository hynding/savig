import { describe, expect, it } from 'vitest';
import { createFrameLayer, createProject, createSceneObject, createKeyframe, createVectorAsset } from '@savig/engine';
import { createFrameSource } from './frameSource';

const svgAsset = {
  id: 'a', kind: 'svg' as const, name: 'box', viewBox: '0 0 10 10', width: 10, height: 10,
  normalizedContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
};

describe('createFrameSource', () => {
  it('bakes the sampled transform for the requested master time into the serialized frame', () => {
    const obj = createSceneObject('a', { id: 'o1', tracks: { x: [createKeyframe(0, 0), createKeyframe(1, 100)] } });
    const project = { ...createProject(), assets: [svgAsset], objects: [obj] };
    const src = createFrameSource(project);
    const at0 = src.frameSvg(0);
    const at1 = src.frameSvg(1);
    expect(at0).toContain('<svg'); // a real document
    expect(at0).not.toBe(at1); // animation visibly baked
    expect(at1).toContain('100'); // the keyframed x landed in the frame
  });

  it('parses ONCE: two frameSvg calls at the same t are byte-identical (stable serialization)', () => {
    const obj = createSceneObject('a', { id: 'o1' });
    const project = { ...createProject(), assets: [svgAsset], objects: [obj] };
    const src = createFrameSource(project);
    expect(src.frameSvg(0.5)).toBe(src.frameSvg(0.5));
  });

  it('swaps frame-by-frame drawings per video frame (frame-layer visibility, slice 5)', () => {
    const layer = createFrameLayer({ id: 'L', zOrder: 0, keys: [{ id: 'k1', time: 0 }, { id: 'k2', time: 0.5 }], end: 1 });
    const d1 = createSceneObject('a', { id: 'd1', zOrder: 1, parentId: 'L', frameKeyId: 'k1' });
    const d2 = createSceneObject('a', { id: 'd2', zOrder: 2, parentId: 'L', frameKeyId: 'k2' });
    const src = createFrameSource({ ...createProject({ fps: 10 }), assets: [svgAsset], objects: [layer, d1, d2] });
    const visOf = (svg: string, id: string) =>
      new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector(`[data-savig-object="${id}"]`)!.getAttribute('visibility');
    const f0 = src.frameSvg(0);
    const f5 = src.frameSvg(0.5);
    expect([visOf(f0, 'd1'), visOf(f0, 'd2')]).toEqual(['visible', 'hidden']);
    expect([visOf(f5, 'd1'), visOf(f5, 'd2')]).toEqual(['hidden', 'visible']);
  });

  it('bakes pathLength-normalized dashes to absolute units, matching the PNG/GIF raster', () => {
    const rect = createVectorAsset('rect', { id: 'r', style: { fill: 'none', stroke: '#000', strokeWidth: 2, strokeDasharray: [0.25, 0.25] } });
    const obj = createSceneObject('r', { id: 'o', shapeBase: { width: 100, height: 50 } });
    const src = createFrameSource({ ...createProject(), assets: [rect], objects: [obj] });
    const svg = src.frameSvg(0);
    expect(svg).not.toContain('pathLength');
    expect(svg).toContain('stroke-dasharray="75 75"');
    expect(src.frameSvg(0)).toBe(svg); // the parsed document is untouched between frames
  });

  it('burns the default caption track into frames only when asked (roadmap 19)', () => {
    const obj = createSceneObject('a', { id: 'o1' });
    const project = {
      ...createProject(),
      assets: [svgAsset],
      objects: [obj],
      captions: [{ id: 't', label: 'English', lang: 'en', cues: [{ start: 0.2, end: 0.6, text: 'Hello & there' }] }],
    };
    expect(createFrameSource(project).frameSvg(0.3)).not.toContain('data-savig-captions');
    const burnt = createFrameSource(project, { captions: true });
    expect(burnt.frameSvg(0.3)).toContain('data-savig-captions');
    expect(burnt.frameSvg(0.3)).toContain('Hello &amp; there');
    expect(burnt.frameSvg(0.8)).not.toContain('data-savig-captions');
  });
});
