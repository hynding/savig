// Copy Motion / Paste Motion / Paste Properties (roadmap 19, spec 2026-12-16-paste-motion-design).
// A motion clip is an object's animation lifted off it: transform keys relative to its pose where
// the motion starts (as a custom motion preset stores them), plus its filters with their keyed
// params and its blend mode. Pasting writes the chosen parts onto another object from a start
// time, relative to that object's own pose, so the motion plays wherever the object sits. Pure.
import { snapToFrame, upsertKeyframe } from './keyframes';
import { PRESET_PROPERTIES } from './presets';
import { sampleObject } from './sample';
import type { BlendMode, Easing, Keyframe, ObjectFilter, PresetProperty, SceneObject } from './types';

/** The parts of a clip that Paste Properties can pick. */
export type MotionPart = 'position' | 'scale' | 'rotation' | 'opacity' | 'filters' | 'blend' | 'eases';

export const MOTION_PARTS: readonly MotionPart[] = ['position', 'scale', 'rotation', 'opacity', 'filters', 'blend', 'eases'];

const PART_PROPS: Record<'position' | 'scale' | 'rotation' | 'opacity', PresetProperty[]> = {
  position: ['x', 'y'],
  scale: ['scaleX', 'scaleY'],
  rotation: ['rotation'],
  opacity: ['opacity'],
};

/** One property's keys, relative to the clip's start pose. */
export interface MotionClipTrack {
  mode: 'offset' | 'factor' | 'absolute';
  /** `dt` is seconds after the clip's start. */
  keys: { dt: number; v: number; easing?: Easing; rotationMode?: Keyframe['rotationMode'] }[];
}

export interface MotionClip {
  /** Seconds from the first key to the last (0 for a pose with no motion). */
  duration: number;
  /** The source's name, for messages. */
  sourceName?: string;
  tracks: Partial<Record<PresetProperty, MotionClipTrack>>;
  /** The source's static pose at the clip's start (used when a property has no keys). */
  pose: Record<PresetProperty, number>;
  filters?: ObjectFilter[];
  /** Filter param keys with times relative to the clip's start. */
  filterTracks?: Record<string, Keyframe[]>;
  blendMode?: BlendMode;
}

/** Lift `obj`'s motion into a clip. The window runs from its first to its last transform or filter
 *  key; with no keys it is the pose at `time`. Always returns a clip (a static one at worst). */
export function copyMotionClip(obj: SceneObject, time: number): MotionClip {
  const props = PRESET_PROPERTIES.filter((p) => (obj.tracks[p]?.length ?? 0) > 0);
  const filterKeys = Object.entries(obj.filterTracks ?? {}).filter(([, t]) => t.length > 0);
  const times = [
    ...props.flatMap((p) => obj.tracks[p]!.map((k) => k.time)),
    ...filterKeys.flatMap(([, t]) => t.map((k) => k.time)),
  ];
  const t0 = times.length ? Math.min(...times) : time;
  const t1 = times.length ? Math.max(...times) : time;
  const at = sampleObject(obj, t0);
  const pose = Object.fromEntries(PRESET_PROPERTIES.map((p) => [p, at[p]])) as Record<PresetProperty, number>;
  const tracks: MotionClip['tracks'] = {};
  for (const p of props) {
    const base = pose[p];
    const scaled = p === 'scaleX' || p === 'scaleY' || p === 'opacity';
    const mode: MotionClipTrack['mode'] = scaled ? (Math.abs(base) > 1e-9 ? 'factor' : 'absolute') : 'offset';
    tracks[p] = {
      mode,
      keys: obj.tracks[p]!.map((kf) => ({
        dt: kf.time - t0,
        v: mode === 'offset' ? kf.value - base : mode === 'factor' ? kf.value / base : kf.value,
        ...(kf.easing ? { easing: kf.easing } : {}),
        ...(kf.rotationMode ? { rotationMode: kf.rotationMode } : {}),
      })),
    };
  }
  const clip: MotionClip = { duration: t1 - t0, tracks, pose };
  if (obj.name) clip.sourceName = obj.name;
  if (obj.filters?.length) clip.filters = structuredClone(obj.filters);
  if (filterKeys.length) {
    clip.filterTracks = Object.fromEntries(filterKeys.map(([key, t]) => [key, t.map((k) => ({ ...structuredClone(k), time: k.time - t0 }))]));
  }
  if (obj.blendMode) clip.blendMode = obj.blendMode;
  return clip;
}

/** True when the clip carries anything for `part` (keys, or filters / a blend mode). */
export function clipHasPart(clip: MotionClip, part: MotionPart): boolean {
  if (part === 'filters') return !!clip.filters?.length;
  if (part === 'blend') return true; // pasting "normal" clears the target's blend mode
  if (part === 'eases') return Object.values(clip.tracks).some((t) => t?.keys.some((k) => k.easing));
  return PART_PROPS[part].some((p) => !!clip.tracks[p]);
}

export interface PasteMotionOpts {
  /** Seconds (frame-snapped); where the pasted motion starts. */
  start: number;
  fps: number;
  /** The parts to paste; default all. Without `eases` pasted keys take the default ease. */
  parts?: readonly MotionPart[];
  /** Paste Properties: a part with no keys in the clip sets the source's static value instead
   *  (as a key at `start` when the target already animates that property). Default false. */
  staticValues?: boolean;
}

const KEY_EPS = 1e-6;

/** `obj` with the clip's chosen parts pasted from `opts.start`. Keys of a pasted property inside
 *  the clip's window give way; keys outside it stay. Filters and the blend mode are replaced. */
export function pasteMotionClip(obj: SceneObject, clip: MotionClip, opts: PasteMotionOpts): SceneObject {
  const parts = new Set(opts.parts ?? MOTION_PARTS);
  const fps = opts.fps;
  const start = Math.max(0, snapToFrame(opts.start, fps));
  const end = start + clip.duration;
  const at = sampleObject(obj, start);
  const tracks = { ...obj.tracks };
  for (const part of ['position', 'scale', 'rotation', 'opacity'] as const) {
    if (!parts.has(part)) continue;
    for (const p of PART_PROPS[part]) {
      const spec = clip.tracks[p];
      if (!spec?.keys.length) {
        if (!opts.staticValues) continue;
        const value = clip.pose[p];
        const own = tracks[p];
        if (own?.length) tracks[p] = upsertKeyframe(own, { time: start, value, easing: 'easeInOut' });
        else obj = { ...obj, base: { ...obj.base, [p]: value } };
        continue;
      }
      const base = at[p];
      const toValue = (v: number) => (spec.mode === 'offset' ? base + v : spec.mode === 'factor' ? base * v : v);
      let track: Keyframe[] = (tracks[p] ?? []).filter((kf) => kf.time < start - KEY_EPS || kf.time > end + KEY_EPS);
      for (const key of spec.keys) {
        const kf: Keyframe = {
          time: snapToFrame(start + key.dt, fps),
          value: toValue(key.v),
          easing: parts.has('eases') ? (key.easing ?? 'easeInOut') : 'easeInOut',
        };
        if (key.rotationMode) kf.rotationMode = key.rotationMode;
        track = upsertKeyframe(track, kf);
      }
      tracks[p] = track;
    }
  }
  let next: SceneObject = { ...obj, tracks };
  if (parts.has('filters') && (clip.filters?.length || opts.staticValues)) {
    next = withoutFilters(next);
    if (clip.filters?.length) {
      next.filters = structuredClone(clip.filters);
      if (clip.filterTracks) {
        next.filterTracks = Object.fromEntries(
          Object.entries(clip.filterTracks).map(([key, t]) => [
            key,
            t.reduce<Keyframe[]>((acc, k) => upsertKeyframe(acc, { ...structuredClone(k), time: snapToFrame(start + k.time, fps), ...(parts.has('eases') ? {} : { easing: 'easeInOut' as Easing }) }), []),
          ]),
        );
      }
    }
  }
  if (parts.has('blend')) {
    if (clip.blendMode) next.blendMode = clip.blendMode;
    else if (next.blendMode) {
      next = { ...next };
      delete next.blendMode;
    }
  }
  return next;
}

function withoutFilters(obj: SceneObject): SceneObject {
  const copy = { ...obj };
  delete copy.filters;
  delete copy.filterTracks;
  return copy;
}
