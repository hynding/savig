// Roadmap 18: Asset Warp bends the outline the same in the SVG document, the runtime and Lottie.
import { describe, it, expect } from 'vitest';
import { addWarpPin, createProject, createSceneObject, createVectorAsset, moveWarpPin } from '@savig/engine';
import type { Project } from '@savig/engine';
import { computeFrame } from '@savig/runtime/frame';
import { renderProjectDocument } from './renderDocument';
import { exportLottie } from './lottie';

function doc(): Project {
  const a = createVectorAsset('rect', { id: 'va', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } });
  const o = { ...createSceneObject('va', { id: 'o' }), shapeBase: { width: 100, height: 20 } };
  const r1 = addWarpPin([o], [a], 'o', { x: 0, y: 10 }, { id: 'l' });
  if ('error' in r1) throw new Error(r1.error);
  const r = addWarpPin(r1.objects, r1.assets, 'o', { x: 100, y: 10 }, { id: 'r' });
  if ('error' in r) throw new Error(r.error);
  let obj = moveWarpPin(r.objects[0], 'r', { x: 100, y: 10 }, 0);
  obj = moveWarpPin(obj, 'r', { x: 100, y: 70 }, 1);
  return { ...createProject({ duration: 1, durationMode: 'manual' }), assets: r.assets, objects: [obj] };
}
const maxY = (d: string) => Math.max(...[...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0])).filter((_v, i) => i % 2 === 1));

describe('Asset Warp across renderers', () => {
  it('the runtime bends the outline as the keyed pin moves', () => {
    const d0 = computeFrame(doc(), 0)[0].pathD!;
    const d1 = computeFrame(doc(), 1)[0].pathD!;
    expect(maxY(d0)).toBeLessThan(25);
    expect(maxY(d1)).toBeGreaterThan(60);
  });
  it('the document shows frame 0', () => {
    const svg = renderProjectDocument(doc());
    const d = /<path d="([^"]+)"/.exec(svg)![1];
    expect(d).toBe(computeFrame(doc(), 0)[0].pathD);
  });
  it('Lottie bakes the bend', () => {
    const r = exportLottie(doc());
    expect(JSON.stringify(r.animation)).toMatch(/"ks":\{"a":1/);
    expect(r.warnings.filter((w) => /warp/i.test(w))).toEqual([]);
  });
});
