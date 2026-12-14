// Camera depth and attach to camera (roadmap 16, spec 2026-12-14-camera-depth), agent surface.
// Root (or scene) objects; fail loud.
import { CAMERA_DEPTH_MAX, CAMERA_DEPTH_MIN, CAMERA_FOCAL } from '@savig/engine';
import type { Project, SceneObject } from '@savig/engine';

export interface DepthInput {
  /** Px behind (+) or in front of (−) the camera's focal plane; null clears it. Undefined leaves it. */
  depth?: number | null;
  /** true attaches to the camera (fixed on the artboard); false detaches. Undefined leaves it. */
  attachToCamera?: boolean;
}

/** Set camera depth and/or attach-to-camera on `ids` (objects, groups or frame layers). Their
 *  descendants follow unless they set their own. Depth 1000 pans at half speed, −500 at double. */
export function setDepth(project: Project, ids: string[], input: DepthInput): Project {
  if (input.depth === undefined && input.attachToCamera === undefined) {
    throw new Error('savig/core: setDepth needs depth and/or attachToCamera');
  }
  if (input.depth !== undefined && input.depth !== null) {
    if (typeof input.depth !== 'number' || !Number.isFinite(input.depth)) throw new Error('savig/core: depth must be a finite number');
    if (input.depth < CAMERA_DEPTH_MIN || input.depth > CAMERA_DEPTH_MAX) {
      throw new Error(`savig/core: depth must be between ${CAMERA_DEPTH_MIN} and ${CAMERA_DEPTH_MAX} (focal distance ${CAMERA_FOCAL})`);
    }
  }
  const want = new Set(ids);
  if (want.size === 0) throw new Error('savig/core: setDepth needs at least one object id');
  for (const id of want) if (!project.objects.some((o) => o.id === id)) throw new Error(`savig/core: no object "${id}"`);
  return {
    ...project,
    objects: project.objects.map((o) => {
      if (!want.has(o.id)) return o;
      const out: SceneObject = { ...o };
      if (input.depth === null) delete out.depth;
      else if (input.depth !== undefined) out.depth = input.depth;
      if (input.attachToCamera === true) out.attachToCamera = true;
      else if (input.attachToCamera === false) delete out.attachToCamera;
      return out;
    }),
  };
}
