/** Camera (M5 slice 8a): an animatable VIEW transform over the whole artboard — pan/zoom/roll,
 *  for Ken-Burns push-ins, follows, reframes. Additive: `Project.camera` ABSENT = no camera =
 *  identity view = byte-identical parity. The camera is a render-time wrapper around the scene, not
 *  an object transform, so `flattenInstances` / per-object `computeFrame` are unaffected. */
import { interpolate } from './interpolate';
import { applyModifier } from './modifiers';
import { fmt } from './transform';
import type { Camera, CameraAxis, CameraPose, Project } from './types';

export function defaultCameraPose(width: number, height: number): CameraPose {
  return { x: width / 2, y: height / 2, zoom: 1, rotation: 0 };
}

/** Sample the camera pose at `time` (animated axis tracks override the static base). */
export function sampleCamera(camera: Camera, time: number): CameraPose {
  const axis = (a: CameraAxis): number => {
    const track = camera.tracks[a];
    const at = (t: number) => (track && track.length > 0 ? interpolate(track, t, a === 'rotation') : camera.base[a]);
    const m = camera.modifiers?.[a];
    return m ? applyModifier(m, `camera:${a}`, track, time, at) : at(time);
  };
  return { x: axis('x'), y: axis('y'), zoom: axis('zoom'), rotation: axis('rotation') };
}

/** SVG transform that frames world point (pose.x,pose.y) at the artboard centre (W/2,H/2) at the
 *  given zoom/rotation: translate(W/2,H/2) · scale(zoom) · rotate(rot) · translate(-x,-y). The
 *  default pose collapses to identity. */
export function cameraTransform(pose: CameraPose, width: number, height: number): string {
  return (
    `translate(${fmt(width / 2)} ${fmt(height / 2)}) ` +
    `scale(${fmt(pose.zoom)}) ` +
    `rotate(${fmt(pose.rotation)}) ` +
    `translate(${fmt(-pose.x)} ${fmt(-pose.y)})`
  );
}

/** Camera view transform for an EXPLICIT camera (per-scene, 8b) at `time`, or null when absent.
 *  Same math as computeCameraTransform but the camera + artboard dims are passed in rather than
 *  read off the project, so each scene can supply its own. */
export function computeSceneCameraTransform(
  camera: Camera | undefined, width: number, height: number, time: number,
): string | null {
  if (!camera) return null;
  return cameraTransform(sampleCamera(camera, time), width, height);
}

/** The camera view transform for the project at `time`, or `null` when there is no camera. */
export function computeCameraTransform(project: Project, time: number): string | null {
  return computeSceneCameraTransform(project.camera, project.meta.width, project.meta.height, time);
}

/** Editor camera tool (spec 2026-11-18-camera-tool): the world point the camera shows at artboard
 *  point (vx, vy) — the inverse of `cameraTransform`. */
export function cameraViewToWorld(pose: CameraPose, width: number, height: number, vx: number, vy: number): { x: number; y: number } {
  const z = pose.zoom || 1;
  const dx = (vx - width / 2) / z;
  const dy = (vy - height / 2) / z;
  const r = (-pose.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: pose.x + dx * c - dy * s, y: pose.y + dx * s + dy * c };
}

/** The world-space corners of what the camera sees (artboard TL, TR, BR, BL), for the editor's
 *  camera frame overlay. The default pose returns the artboard itself. */
export function cameraFrameCorners(pose: CameraPose, width: number, height: number): { x: number; y: number }[] {
  return [
    cameraViewToWorld(pose, width, height, 0, 0),
    cameraViewToWorld(pose, width, height, width, 0),
    cameraViewToWorld(pose, width, height, width, height),
    cameraViewToWorld(pose, width, height, 0, height),
  ];
}

/** Pan the camera so the picture moves by (dx, dy) artboard units: the camera itself moves the
 *  opposite way, scaled by zoom and turned by its rotation. */
export function panCameraBy(pose: CameraPose, dx: number, dy: number): CameraPose {
  const z = pose.zoom || 1;
  const r = (-pose.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const wx = (dx * c - dy * s) / z;
  const wy = (dx * s + dy * c) / z;
  return { ...pose, x: pose.x - wx, y: pose.y - wy };
}

/** Camera zoom limits for the editor tool and authoring verbs. */
export const CAMERA_ZOOM_MIN = 0.05;
export const CAMERA_ZOOM_MAX = 20;
export function clampCameraZoom(z: number): number {
  return Math.min(CAMERA_ZOOM_MAX, Math.max(CAMERA_ZOOM_MIN, z));
}

// ── Camera depth and attach to camera (roadmap 16, spec 2026-12-14-camera-depth) ──────────────
//
// An object (or group, or frame layer) in the root or scene timeline can sit at a DEPTH behind
// (+) or in front of (−) the camera's focal plane, in artboard pixels. The camera is a pinhole
// FOCAL px from the focal plane at zoom 1; zoom z dollies it to FOCAL/z. A layer keeps its
// authored size and place while the camera is at rest, and parallaxes once it moves: a pan of Δ
// moves it by Δ·FOCAL/(FOCAL+depth), a zoom scales it by z(FOCAL+depth)/(FOCAL+z·depth). So far
// layers drift and grow slowly, near layers rush past, and a layer at infinite depth never moves.
// ATTACHED layers ignore the camera entirely (a HUD, captions, a vignette).
//
// Renderers never see this: flattenInstances (with `cameraDepth`) prepends a correction to each
// affected leaf's transform, C⁻¹·C_layer, so the leaf still sits inside the one
// [data-savig-camera] group and every exporter that already follows leaf transforms (runtime,
// SMIL, CSS, Lottie, raster) gets parallax for free. No camera, or no depth/attach set, adds
// nothing (parity).

/** The focal distance, in artboard px, of the camera at zoom 1. */
export const CAMERA_FOCAL = 1000;
/** Depth limits: a layer can come at most 90% of the way to the camera, and 100 focal lengths back. */
export const CAMERA_DEPTH_MIN = -0.9 * CAMERA_FOCAL;
export const CAMERA_DEPTH_MAX = 100 * CAMERA_FOCAL;

export function clampCameraDepth(depth: number): number {
  if (!Number.isFinite(depth)) return 0;
  return Math.min(CAMERA_DEPTH_MAX, Math.max(CAMERA_DEPTH_MIN, depth));
}

/** How a layer relates to the camera: attached (no camera), or at a depth. */
export type CameraLayer = { attach: true } | { depth: number };

/** The camera layer an object follows: its own `attachToCamera` / `depth`, else the nearest
 *  ancestor's (by `parentId`). Undefined = the focal plane, the ordinary camera (parity). */
export function cameraLayerOf(
  obj: { id: string; parentId?: string; depth?: number; attachToCamera?: boolean },
  objectsById: ReadonlyMap<string, { id: string; parentId?: string; depth?: number; attachToCamera?: boolean }>,
): CameraLayer | undefined {
  const seen = new Set<string>();
  let cur: typeof obj | undefined = obj;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.attachToCamera) return { attach: true };
    if (typeof cur.depth === 'number' && Number.isFinite(cur.depth)) return { depth: clampCameraDepth(cur.depth) };
    cur = cur.parentId ? objectsById.get(cur.parentId) : undefined;
  }
  return undefined;
}

/** The pose a camera at `pose` has for a layer at `depth` (same rotation; parallaxed pan and zoom).
 *  Depth 0, or the rest pose, returns `pose` unchanged. */
export function depthCameraPose(pose: CameraPose, width: number, height: number, depth: number): CameraPose {
  const d = clampCameraDepth(depth);
  if (d === 0) return pose;
  const F = CAMERA_FOCAL;
  const k = F / (F + d);
  const z = pose.zoom;
  // A near layer the camera has dollied past would flip; hold it just in front of the lens.
  const den = Math.max(F + z * d, 0.05 * F);
  return {
    x: width / 2 + (pose.x - width / 2) * k,
    y: height / 2 + (pose.y - height / 2) * k,
    zoom: (z * (F + d)) / den,
    rotation: pose.rotation,
  };
}

const NEAR = 1e-9;

/** The transform to prepend (inside the camera group) to draw a layer in its own camera:
 *  C⁻¹·C_layer. '' when it is the identity (depth 0, a camera at rest, or a degenerate zoom). */
export function cameraLayerCorrection(pose: CameraPose, width: number, height: number, layer: CameraLayer): string {
  const z = pose.zoom;
  if (!(Math.abs(z) > NEAR) || !Number.isFinite(z)) return '';
  if ('attach' in layer) {
    // C⁻¹ = translate(x y) rotate(−r) scale(1/z) translate(−W/2 −H/2)
    const rest = Math.abs(z - 1) < NEAR && Math.abs(pose.rotation) < NEAR &&
      Math.abs(pose.x - width / 2) < NEAR && Math.abs(pose.y - height / 2) < NEAR;
    if (rest) return '';
    return (
      `translate(${fmt(pose.x)} ${fmt(pose.y)}) rotate(${fmt(-pose.rotation)}) scale(${fmt(1 / z)}) ` +
      `translate(${fmt(-width / 2)} ${fmt(-height / 2)})`
    );
  }
  const lp = depthCameraPose(pose, width, height, layer.depth);
  const s = lp.zoom / z;
  if (Math.abs(s - 1) < NEAR && Math.abs(lp.x - pose.x) < NEAR && Math.abs(lp.y - pose.y) < NEAR) return '';
  // Uniform scale commutes with the camera's rotation, so C⁻¹·C_layer has no rotate:
  // translate(p) scale(z_layer/z) translate(−p_layer).
  return `translate(${fmt(pose.x)} ${fmt(pose.y)}) scale(${fmt(s)}) translate(${fmt(-lp.x)} ${fmt(-lp.y)})`;
}
