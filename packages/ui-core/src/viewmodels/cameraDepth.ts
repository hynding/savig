// Camera depth and attach to camera (roadmap 16, spec 2026-12-14-camera-depth): the Inspector's
// Camera depth section for the selected object or group in the main timeline (or a scene).
import { CAMERA_DEPTH_MAX, CAMERA_DEPTH_MIN, CAMERA_FOCAL, cameraLayerOf } from '@savig/engine';
import { selectActiveAssetId, selectActiveObjects, selectActiveSceneCamera, type EditorState } from '@savig/editor-state';

export interface CameraDepthVM {
  /** The object's own depth in px (null = not set here). */
  depth: number | null;
  /** The object's own attach-to-camera flag. */
  attached: boolean;
  /** What it follows from an enclosing group when it sets nothing itself, e.g. "Depth 500 from Sky". */
  inherited: string | null;
  /** How fast a camera pan moves it, as a percentage of the focal plane (100 = normal; null when attached). */
  panPercent: number | null;
  /** Whether the view has a camera at all (no camera = nothing to parallax yet). */
  hasCamera: boolean;
  min: number;
  max: number;
}

export function cameraDepthVM(s: EditorState, objectId: string): CameraDepthVM | null {
  if (selectActiveAssetId(s) != null) return null; // symbols have no camera
  const objects = selectActiveObjects(s);
  const byId = new Map(objects.map((o) => [o.id, o] as const));
  const obj = byId.get(objectId);
  if (!obj) return null;
  const own = typeof obj.depth === 'number' ? obj.depth : null;
  const attached = obj.attachToCamera === true;
  const effective = cameraLayerOf(obj, byId);
  let inherited: string | null = null;
  if (own === null && !attached && effective && obj.parentId) {
    // Name the ancestor that sets it.
    let cur = byId.get(obj.parentId);
    while (cur && !cur.attachToCamera && typeof cur.depth !== 'number') cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    if (cur) inherited = 'attach' in effective ? `Attached to camera via ${cur.name}` : `Depth ${effective.depth} from ${cur.name}`;
  }
  const panPercent = effective && 'attach' in effective
    ? null
    : Math.round((CAMERA_FOCAL / (CAMERA_FOCAL + (effective?.depth ?? 0))) * 100);
  return {
    depth: own,
    attached,
    inherited,
    panPercent,
    hasCamera: !!selectActiveSceneCamera(s),
    min: CAMERA_DEPTH_MIN,
    max: CAMERA_DEPTH_MAX,
  };
}
