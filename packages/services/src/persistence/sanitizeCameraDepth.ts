import { clampCameraDepth, type Project, type SceneObject } from '@savig/engine';
import { sanitizeAllObjects } from './sanitizeMasks';

// Camera depth (roadmap 16, spec 2026-12-14-camera-depth): load-time check. A `depth` that is not a
// finite number is dropped and a finite one is clamped to the supported range; `attachToCamera`
// is kept only as literal `true`.
function sanitizeObjectDepth(o: SceneObject): SceneObject {
  const hasDepth = 'depth' in o;
  const hasAttach = 'attachToCamera' in o;
  if (!hasDepth && !hasAttach) return o;
  const d0 = (o as { depth?: unknown }).depth;
  const depthOk = !hasDepth || (typeof d0 === 'number' && Number.isFinite(d0) && clampCameraDepth(d0) === d0);
  const attachOk = !hasAttach || (o as { attachToCamera?: unknown }).attachToCamera === true;
  if (depthOk && attachOk) return o;
  const out = { ...o };
  if (hasDepth) {
    const d = (o as { depth?: unknown }).depth;
    if (typeof d === 'number' && Number.isFinite(d)) out.depth = clampCameraDepth(d);
    else delete out.depth;
  }
  if (hasAttach && (o as { attachToCamera?: unknown }).attachToCamera !== true) delete out.attachToCamera;
  return out;
}

export function sanitizeCameraDepth(project: Project): Project {
  return sanitizeAllObjects(project, sanitizeObjectDepth);
}
