import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { importLottieInto, openLottie, validateProject, describeProject, addRect } from './index';

const LOTTIE = {
  v: '5.7.0', fr: 30, ip: 0, op: 45, w: 200, h: 100, nm: 'Box anim', ddd: 0, assets: [],
  layers: [{
    ddd: 0, ind: 1, ty: 4, nm: 'Box', sr: 1, ip: 0, op: 45, st: 0, bm: 0, ao: 0,
    ks: { a: { a: 0, k: [0, 0] }, p: { a: 1, k: [{ t: 0, s: [20, 50], o: { x: [0.4], y: [0] }, i: { x: [0.6], y: [1] } }, { t: 45, s: [180, 50] }] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
    shapes: [
      { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [40, 40] }, r: { a: 0, k: 0 } },
      { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
    ],
  }],
};
const json = JSON.stringify(LOTTIE);

describe('core Lottie import (roadmap 16)', () => {
  it('opens a Lottie as a project', () => {
    const { project, warnings } = openLottie(json, { name: 'Hero' });
    expect(project.meta).toMatchObject({ name: 'Hero', width: 200, height: 100, fps: 30, duration: 1.5 });
    expect(warnings).toEqual([]);
    expect(validateProject(project).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('adds a Lottie as a symbol with one centred instance, twice without collisions', () => {
    let p = addRect(createProject({ width: 400, height: 300 }), { id: 'bg', x: 0, y: 0, width: 400, height: 300 }).project;
    const a = importLottieInto(p, json, { id: 'hero' });
    p = a.project;
    expect(a.symbolId).toBe('lottie-symbol');
    const inst = p.objects.find((o) => o.id === 'hero')!;
    expect(inst).toMatchObject({ assetId: 'lottie-symbol', anchorX: 100, anchorY: 50, zOrder: 1 });
    expect(inst.base).toMatchObject({ x: 100, y: 100 });
    const b = importLottieInto(p, json, { x: 0, y: 0, name: 'Copy' });
    expect(b.symbolId).toBe('lottie2-symbol');
    expect(b.project.objects.find((o) => o.id === b.id)!.base).toMatchObject({ x: -100, y: -50 });
    expect(validateProject(b.project).filter((i) => i.severity === 'error')).toEqual([]);
    expect(describeProject(b.project)).toContain('Copy');
    expect(() => importLottieInto(b.project, json, { id: 'hero' })).toThrow(/taken/);
  });
});
