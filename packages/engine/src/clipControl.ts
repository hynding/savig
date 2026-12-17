// Movie-clip control (roadmap 20 slice 1, spec 2026-12-17-movie-clip-control-design): scripts
// play, stop and jump a symbol instance's OWN timeline, the way Flash movie clips answer
// play() / stop() / gotoAndPlay() / gotoAndStop(). The interactive session keeps one
// `ClipState` per controlled instance; every painter turns those into `clipTimes` (instance
// render id -> internal seconds) that `flattenInstances` uses in place of the authored remap. An
// instance no script has touched keeps its authored timing (parity).
//
// A controlled clip runs on the WALL clock, not the main timeline: a clip keeps playing while the
// main timeline is stopped, as a Flash movie clip does.
import { symbolEffectiveDuration } from './duration';
import { instanceChildTime } from './symbol';
import type { Project, SceneObject, SymbolAsset } from './types';

/** One controlled instance: where its internal clock stood (`base`, symbol seconds) at wall
 *  time `at` (seconds), and whether it runs from there. */
export interface ClipState {
  playing: boolean;
  base: number;
  at: number;
}

/** What a clip needs from its instance and symbol to advance. */
export interface ClipInfo {
  /** The symbol's effective internal length (seconds); 0 = a static symbol. */
  duration: number;
  /** Internal seconds per wall second (the instance's timing speed, else 1). */
  speed: number;
  /** Wrap at the end (default), or hold the last frame (the instance's timing says play once). */
  loop: boolean;
}

/** The instance's clip facts. `null` when `obj` is not a symbol instance. */
export function clipInfo(obj: SceneObject, project: Pick<Project, 'assets'>): ClipInfo | null {
  const asset = project.assets.find((a) => a.id === obj.assetId);
  if (!asset || asset.kind !== 'symbol') return null;
  const t = obj.symbolTime;
  return {
    duration: symbolEffectiveDuration(asset),
    speed: t && t.speed > 0 ? t.speed : 1,
    loop: t ? t.loop : true,
  };
}

/** Clamp or wrap an internal time into the clip's [0, duration]. */
export function fitClipTime(t: number, info: ClipInfo): number {
  if (!(info.duration > 0) || !Number.isFinite(t)) return 0;
  if (t <= 0) return 0;
  if (!info.loop) return Math.min(t, info.duration);
  // A looping clip shows [0, duration): the end instant is frame 0 again.
  return t % info.duration;
}

/** A controlled clip's internal time at wall time `now`. */
export function clipTimeAt(state: ClipState, info: ClipInfo, now: number): number {
  const t = state.playing ? state.base + Math.max(0, now - state.at) * info.speed : state.base;
  return fitClipTime(t, info);
}

/** Has a playing, non-looping clip run off its end (it then holds, and needs no more frames)? */
export function clipFinished(state: ClipState, info: ClipInfo, now: number): boolean {
  if (!state.playing) return true;
  if (!(info.duration > 0)) return true;
  if (info.loop) return false;
  return state.base + Math.max(0, now - state.at) * info.speed >= info.duration;
}

/** Internal seconds of a 1-based frame number at `fps`. Non-integers round down; below 1 is
 *  frame 1. */
export function clipFrameTime(frame: number, fps: number): number {
  if (!Number.isFinite(frame) || !(fps > 0)) return 0;
  return Math.max(0, Math.floor(frame) - 1) / fps;
}

/** The 1-based frame an internal time shows at `fps`. */
export function clipFrameAt(time: number, fps: number): number {
  if (!(fps > 0) || !Number.isFinite(time)) return 1;
  return Math.floor(time * fps + 1e-6) + 1;
}

/** A frame label's time inside a symbol: the first frame-layer key carrying that label (labels are
 *  compared exactly). Undefined when no key has it. */
export function clipLabelTime(asset: SymbolAsset, label: string): number | undefined {
  let best: number | undefined;
  for (const o of asset.objects) {
    for (const k of o.frames?.keys ?? []) {
      if (k.label === label && (best === undefined || k.time < best)) best = k.time;
    }
  }
  return best;
}

/** Every frame label inside a symbol, in time order (for the editor's pickers). */
export function clipLabels(asset: SymbolAsset): string[] {
  const out: Array<{ label: string; time: number }> = [];
  const seen = new Set<string>();
  for (const o of asset.objects) {
    for (const k of o.frames?.keys ?? []) {
      if (k.label && !seen.has(k.label)) {
        seen.add(k.label);
        out.push({ label: k.label, time: k.time });
      }
    }
  }
  return out.sort((a, b) => a.time - b.time).map((x) => x.label);
}

/** The authored internal time of an instance at its scene's local time (where a clip starts from
 *  when a script first takes control of it). */
export function authoredClipTime(obj: SceneObject, project: Pick<Project, 'assets'>, localTime: number): number {
  const asset = project.assets.find((a) => a.id === obj.assetId);
  if (!asset || asset.kind !== 'symbol') return 0;
  return instanceChildTime(obj, localTime, asset);
}
