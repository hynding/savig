// Copy Motion / Paste Motion for agents (roadmap 19, spec 2026-12-16-paste-motion-design). The
// same engine motion clip the editor's commands use, so a script gets the same keys.
import { MOTION_PARTS, copyMotionClip, pasteMotionClip, type MotionClip, type MotionPart, type Project } from '@savig/engine';

/** Lift an object's animation (keys relative to its pose, eases, filters, blend mode). */
export function copyMotion(project: Project, objectId: string, time = 0): MotionClip {
  const o = project.objects.find((x) => x.id === objectId);
  if (!o) throw new Error(`savig/core: no object "${objectId}"`);
  return copyMotionClip(o, time);
}

export interface PasteMotionOptions {
  /** Seconds where the pasted motion starts (default 0). */
  start?: number;
  /** The parts to paste (default every part). */
  parts?: readonly MotionPart[];
  /** Paste Properties: a part the source did not animate sets its static value instead. */
  staticValues?: boolean;
}

/** Paste a clip onto each target, relative to each target's own pose at `start`. */
export function pasteMotion(project: Project, clip: MotionClip, targetIds: readonly string[], opts: PasteMotionOptions = {}): Project {
  for (const p of opts.parts ?? []) if (!MOTION_PARTS.includes(p)) throw new Error(`savig/core: unknown motion part "${p}" (use ${MOTION_PARTS.join(', ')})`);
  const ids = new Set(targetIds);
  for (const id of ids) if (!project.objects.some((o) => o.id === id)) throw new Error(`savig/core: no object "${id}"`);
  const fps = project.meta.fps;
  return {
    ...project,
    objects: project.objects.map((o) =>
      ids.has(o.id) ? pasteMotionClip(o, clip, { start: opts.start ?? 0, fps, parts: opts.parts, staticValues: opts.staticValues }) : o,
    ),
  };
}

/** Copy `fromId`'s motion and paste it onto `toIds` in one go. */
export function transferMotion(project: Project, fromId: string, toIds: readonly string[], opts: PasteMotionOptions = {}): Project {
  return pasteMotion(project, copyMotion(project, fromId), toIds, opts);
}
