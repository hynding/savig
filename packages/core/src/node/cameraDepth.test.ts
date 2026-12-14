import { describe, expect, it } from 'vitest';
import { createProject, depthCameraPose, sampleCamera, type Project } from '@savig/engine';
import { addRect } from '../build';
import { kenBurns } from '../camera';
import { renderAnimatedSvgNode, renderCssSvgNode } from './animatedSvg';
import { renderFrameRgba } from './render';

// Camera depth (roadmap 16, spec 2026-12-14-camera-depth): render parity against the definition.
// A layer at depth d must draw exactly like the same layer, at depth 0, seen by the camera's
// depth pose; an attached layer like the same layer with no camera at all.

function diff(a: Project, b: Project, time: number): number {
  const x = renderFrameRgba(a, time);
  const y = renderFrameRgba(b, time);
  let sum = 0;
  for (let i = 0; i < x.pixels.length; i++) sum += Math.abs(x.pixels[i] - y.pixels[i]);
  return sum / x.pixels.length;
}

function scene(extra: { depth?: number; attachToCamera?: true }): Project {
  let p = createProject({ width: 320, height: 200, fps: 10, duration: 1, durationMode: 'manual' });
  p = addRect(p, { id: 'a', x: 60, y: 50, width: 80, height: 50, style: { fill: '#cc3333' } }).project;
  p = addRect(p, { id: 'b', x: 190, y: 110, width: 60, height: 40, style: { fill: '#3355cc' } }).project;
  p = kenBurns(p, { x: 160, y: 100, zoom: 1, rotation: 0 }, { x: 220, y: 80, zoom: 1.5, rotation: 12 }, { duration: 1, easing: 'linear' });
  return { ...p, objects: p.objects.map((o) => (o.id === 'a' ? { ...o, ...extra } : o)) };
}

const only = (p: Project, id: string): Project => ({ ...p, objects: p.objects.filter((o) => o.id === id) });

describe('camera depth renders', () => {
  it('a layer at depth draws as the camera’s depth pose sees it', () => {
    for (const depth of [1000, -400]) {
      const p = scene({ depth });
      for (const t of [0, 0.5, 1]) {
        const pose = depthCameraPose(sampleCamera(p.camera!, t), 320, 200, depth);
        const ref: Project = { ...only(p, 'a'), objects: only(p, 'a').objects.map((o) => ({ ...o, depth: undefined })), camera: { base: pose, tracks: {} } };
        expect(diff(only(p, 'a'), ref, t)).toBeLessThan(0.05);
      }
    }
  });

  it('an attached layer ignores the camera; plain layers are unchanged (parity)', () => {
    const p = scene({ attachToCamera: true });
    const noCam = { ...only(p, 'a'), camera: undefined, objects: only(p, 'a').objects.map((o) => ({ ...o, attachToCamera: undefined })) };
    for (const t of [0, 0.5, 1]) expect(diff(only(p, 'a'), noCam, t)).toBeLessThan(0.05);
    const plain = scene({});
    expect(diff(only(plain, 'b'), only(p, 'b'), 0.7)).toBe(0);
  });

  it('a depth layer parallaxes against the focal plane over time', () => {
    const still = scene({});
    const far = scene({ depth: 3000 });
    expect(diff(still, far, 0)).toBe(0); // the camera starts at rest
    expect(diff(still, far, 1)).toBeGreaterThan(0.5);
  });

  it('SMIL and CSS exports animate the depth layer and leave a plain project alone', () => {
    const smil = renderAnimatedSvgNode(scene({ depth: 1000 }));
    const plainSmil = renderAnimatedSvgNode(scene({}));
    // Plain rects only ride the camera group's three animations; at depth "a" animates too.
    const count = (svg: string) => (svg.match(/<animateTransform/g) ?? []).length;
    expect(count(plainSmil)).toBe(3);
    expect(count(smil)).toBeGreaterThan(3);
    const css = renderCssSvgNode(scene({ depth: 1000 }));
    expect(css).toMatch(/@keyframes/);
    expect(css.length).toBeGreaterThan(renderCssSvgNode(scene({})).length);
  });

  it('multi-scene projects use each scene’s own camera', () => {
    const p = scene({ depth: 1000 });
    const multi: Project = {
      ...p, objects: [], camera: undefined,
      scenes: [{ id: 's1', name: 'S1', objects: p.objects, camera: p.camera, duration: 1 }],
    } as Project;
    for (const t of [0.5, 1]) expect(diff(multi, p, t)).toBeLessThan(0.05);
  });
});
