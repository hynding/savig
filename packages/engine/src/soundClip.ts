// Sound clip lengths with repeats (roadmap 19). A leaf module: duration and scenes read it.
import type { AudioClip } from './types';

/** A clip's source length (one play). */
export const clipLength = (c: AudioClip): number => Math.max(0, c.outPoint - c.inPoint);

/** Plays of a clip as authored: `repeat` when it is a whole number >= 2, else 1. */
export function clipPlays(c: AudioClip): number {
  return c.repeat !== undefined && Number.isInteger(c.repeat) && c.repeat >= 2 ? c.repeat : 1;
}

/** Where a clip's sound ends on its timeline, counting repeats (a looping clip counts once: it
 *  runs to whatever end the rest of the timeline sets). A 'stop' clip ends where it starts. */
export function clipTimelineEnd(c: AudioClip): number {
  if (c.sync === 'stop') return c.startTime;
  return c.startTime + clipLength(c) * (c.loop ? 1 : clipPlays(c));
}

