import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject } from './project';
import {
  CAMERA_DEPTH_MIN, CAMERA_FOCAL, cameraLayerCorrection, cameraLayerOf, cameraTransform, clampCameraDepth,
  defaultCameraPose, depthCameraPose,
} from './camera';
import { flattenInstances } from './symbol';
import { parseTransformList, type Mat2x3 } from './geom/svg/flattenSvg';
import type { CameraPose, SceneObject } from './types';

const W = 640;
const H = 360;
const apply = (m: Mat2x3, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
const screen = (transform: string, x: number, y: number) => apply(parseTransformList(transform), x, y);

describe('camera depth math (roadmap 16)', () => {
  it('depth 0 and the rest pose leave the camera alone', () => {
    const pose: CameraPose = { x: 400, y: 100, zoom: 2, rotation: 10 };
    expect(depthCameraPose(pose, W, H, 0)).toBe(pose);
    const rest = defaultCameraPose(W, H);
    expect(depthCameraPose(rest, W, H, 800)).toEqual(rest);
    expect(cameraLayerCorrection(rest, W, H, { depth: 800 })).toBe('');
    expect(cameraLayerCorrection(rest, W, H, { attach: true })).toBe('');
  });

  it('a pan moves a far layer less and a near layer more', () => {
    const pose: CameraPose = { x: W / 2 + 100, y: H / 2, zoom: 1, rotation: 0 };
    const far = depthCameraPose(pose, W, H, CAMERA_FOCAL); // k = 1/2
    expect(far.x).toBeCloseTo(W / 2 + 50);
    expect(far.zoom).toBeCloseTo(1);
    const near = depthCameraPose(pose, W, H, -CAMERA_FOCAL / 2); // k = 2
    expect(near.x).toBeCloseTo(W / 2 + 200);
  });

  it('a zoom scales near layers more and leaves infinitely far ones nearly still', () => {
    const pose: CameraPose = { x: W / 2, y: H / 2, zoom: 2, rotation: 0 };
    expect(depthCameraPose(pose, W, H, CAMERA_FOCAL).zoom).toBeCloseTo((2 * 2000) / 3000);
    expect(depthCameraPose(pose, W, H, -CAMERA_FOCAL / 4).zoom).toBeCloseTo((2 * 750) / 500);
    expect(depthCameraPose(pose, W, H, 1e9).zoom).toBeCloseTo((2 * 101000) / 201000); // clamped to 100 F
    // A near layer the camera dollies past is held in front of the lens (finite, positive).
    const past = depthCameraPose({ ...pose, zoom: 20 }, W, H, -800);
    expect(Number.isFinite(past.zoom) && past.zoom > 0).toBe(true);
  });

  it('clamps depth into range', () => {
    expect(clampCameraDepth(-5000)).toBe(CAMERA_DEPTH_MIN);
    expect(clampCameraDepth(Number.NaN)).toBe(0);
  });

  it('the correction composes the camera into the layer camera (C · corr = C_layer)', () => {
    const pose: CameraPose = { x: 250, y: 140, zoom: 1.6, rotation: 23 };
    const C = cameraTransform(pose, W, H);
    for (const depth of [600, -300]) {
      const corr = cameraLayerCorrection(pose, W, H, { depth });
      const CL = cameraTransform(depthCameraPose(pose, W, H, depth), W, H);
      for (const [x, y] of [[0, 0], [100, 50], [600, 300]]) {
        const a = screen(`${C} ${corr}`, x, y);
        const b = screen(CL, x, y);
        expect(a.x).toBeCloseTo(b.x, 1);
        expect(a.y).toBeCloseTo(b.y, 1);
      }
    }
    // Attached: C · corr is the identity.
    const corr = cameraLayerCorrection(pose, W, H, { attach: true });
    const p = screen(`${C} ${corr}`, 123, 45);
    expect(p.x).toBeCloseTo(123, 2);
    expect(p.y).toBeCloseTo(45, 2);
  });

  it('cameraLayerOf takes the nearest setting up the parent chain; attach wins on one object', () => {
    const g = { id: 'g', depth: 500 } as SceneObject;
    const a = { id: 'a', parentId: 'g' } as SceneObject;
    const b = { id: 'b', parentId: 'g', depth: 0 } as SceneObject;
    const h = { id: 'h', attachToCamera: true, depth: 300 } as SceneObject;
    const byId = new Map([g, a, b, h].map((o) => [o.id, o] as const));
    expect(cameraLayerOf(a, byId)).toEqual({ depth: 500 });
    expect(cameraLayerOf(b, byId)).toEqual({ depth: 0 });
    expect(cameraLayerOf(h, byId)).toEqual({ attach: true });
    expect(cameraLayerOf({ id: 'x' }, byId)).toBeUndefined();
  });
});

describe('flattenInstances cameraDepth', () => {
  const project = () => {
    const p = createProject({ width: W, height: H });
    const sym = { id: 'sym', kind: 'symbol' as const, name: 'S', width: 10, height: 10, objects: [createSceneObject('', { id: 'inner', depth: 900 })] };
    p.assets = [sym as never];
    p.objects = [
      createSceneObject('', { id: 'bg', depth: 1000 }),
      createSceneObject('', { id: 'hud', attachToCamera: true }),
      createSceneObject('sym', { id: 'inst', depth: 1000 }),
      createSceneObject('', { id: 'plain' }),
    ];
    p.camera = { base: { x: W / 2 + 100, y: H / 2, zoom: 1, rotation: 0 }, tracks: {} };
    return p;
  };
  const prefixes = (p: ReturnType<typeof project>, cameraDepth?: boolean) =>
    Object.fromEntries(flattenInstances(p, 0, { cameraDepth }).map((l) => [l.renderId, l.transformPrefix] as const));

  it('adds nothing by default, without a camera, or for plain objects (parity)', () => {
    const p = project();
    const bare = prefixes({ ...p, camera: undefined }, true);
    expect(prefixes(p)).toEqual(bare);
    expect([bare.bg, bare.hud, bare.plain]).toEqual(['', '', '']);
    expect(prefixes(p, true).plain).toBe('');
  });

  it('prefixes depth and attached leaves once, at the root (symbol internals ignore depth)', () => {
    const pre = prefixes(project(), true);
    expect(pre.bg).toBe('translate(420 180) scale(1) translate(-370 -180)');
    expect(pre.hud).toBe('translate(420 180) rotate(0) scale(1) translate(-320 -180)');
    // The instance's leaf: the root correction, then the instance transform; `inner`'s own depth is ignored.
    expect(pre['inst/inner'].startsWith('translate(420 180) scale(1) translate(-370 -180) ')).toBe(true);
    expect(pre['inst/inner'].match(/translate\(420 180\)/g)).toHaveLength(1);
  });
});
