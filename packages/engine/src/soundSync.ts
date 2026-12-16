// Sound sync, repeats and symbol sounds (roadmap 19, spec 2026-12-16-sound-sync-design).
//
// Every player (the editor transport, the offline video mix, the exported HTML runtime) plays a
// flat list of plain timeline clips. `expandAudioClips` turns the authored model into that list:
// repeats and loops become back-to-back copies, sounds on a symbol's own timeline become one clip
// per time an instance's clock reaches them, 'start' clips that would overlap the same sound are
// dropped, and 'stop' clips cut the same sound short. What is left carries `sync: 'event'` (play
// whole, never from the middle) or no sync (stream: follows the playhead).
//
// A project with no sync, repeat, loop or symbol sounds expands to its own `audioClips` array,
// the same reference (parity).

import { computeProjectDuration, symbolEffectiveDuration } from './duration';
import { resolveTimeline } from './scenes';
import { instanceChildTime } from './symbol';
import { clipLength, clipPlays } from './soundClip';
import type { AudioClip, Project, SceneObject, SymbolAsset } from './types';

/** True when the project uses nothing from roadmap 19's sound model, so players can use
 *  `audioClips` as they are. */
function plainAudio(project: Project): boolean {
  const plain = (c: AudioClip) => c.sync === undefined && c.repeat === undefined && c.loop === undefined;
  return project.audioClips.every(plain) && !project.assets.some((a) => a.kind === 'symbol' && a.audioClips?.length);
}

export interface ExpandOptions {
  /** Where loops stop. Default: the project's duration. */
  end?: number;
  /** Seconds between clock samples when following symbol instances. Default: one frame. */
  step?: number;
}

/** The flat list of clips every player schedules (see the file comment). */
export function expandAudioClips(project: Project, opts: ExpandOptions = {}): AudioClip[] {
  if (plainAudio(project)) return project.audioClips;
  const end = opts.end ?? computeProjectDuration(project);
  const step = opts.step ?? 1 / Math.max(1, project.meta.fps || 30);

  const placed: AudioClip[] = [...project.audioClips, ...symbolSoundClips(project, end, step)];

  // Repeats and loops: back-to-back copies, each keeping the clip's fades.
  const copies: AudioClip[] = [];
  for (const c of placed) {
    const len = clipLength(c);
    if (c.sync === 'stop' || len <= 0) {
      copies.push(c);
      continue;
    }
    const plays = c.loop ? Math.max(1, Math.ceil((end - c.startTime) / len - 1e-9)) : clipPlays(c);
    for (let k = 0; k < plays; k++) {
      const copy: AudioClip = { ...c, id: k === 0 ? c.id : `${c.id}#${k + 1}`, startTime: c.startTime + k * len };
      delete copy.repeat;
      delete copy.loop;
      copies.push(copy);
    }
  }
  // Ordered by start; at the same time a 'stop' acts first, so a sound started there survives.
  copies.sort((a, b) => a.startTime - b.startTime || Number(b.sync === 'stop') - Number(a.sync === 'stop'));

  const kept: AudioClip[] = [];
  const endOf = (c: AudioClip) => c.startTime + clipLength(c);
  for (const c of copies) {
    if (c.sync === 'stop') {
      for (let i = 0; i < kept.length; i++) {
        const k = kept[i];
        if (k.assetId !== c.assetId || k.startTime >= c.startTime || endOf(k) <= c.startTime) continue;
        const cut = c.startTime - k.startTime;
        kept[i] = { ...k, outPoint: k.inPoint + cut, ...(k.fadeOut !== undefined ? { fadeOut: Math.min(k.fadeOut, cut) } : {}) };
      }
      continue;
    }
    if (c.sync === 'start' && kept.some((k) => k.assetId === c.assetId && k.startTime <= c.startTime && endOf(k) > c.startTime)) {
      continue;
    }
    const out: AudioClip = { ...c };
    if (c.sync === 'start' || c.sync === 'event') out.sync = 'event';
    else delete out.sync;
    kept.push(out);
  }
  return kept;
}

/** The assets a project's sounds play (timeline clips and sounds inside symbols). */
export function soundAssetIds(project: Project): string[] {
  const ids = new Set(project.audioClips.map((c) => c.assetId));
  for (const a of project.assets) if (a.kind === 'symbol') for (const c of a.audioClips ?? []) ids.add(c.assetId);
  return [...ids];
}

// --- Symbol sounds ---

/** One timeline clip per time a visible instance's internal clock reaches one of its symbol's
 *  sounds, going forward (loops replay them; a ping-pong's backward pass and a frozen or held
 *  clock do not). Nested instances compose their clocks. Followed on the master timeline by
 *  sampling every `step` seconds and interpolating the crossing. */
function symbolSoundClips(project: Project, end: number, step: number): AudioClip[] {
  const byId = new Map(project.assets.map((a) => [a.id, a] as const));
  const out: AudioClip[] = [];
  const steps = Math.max(1, Math.ceil(end / step));
  const times = Array.from({ length: steps + 1 }, (_, i) => Math.min(end, i * step));

  const walk = (objects: SceneObject[], clock: number[], path: string, visited: Set<string>) => {
    for (const o of objects) {
      if (o.hidden) continue;
      const asset = byId.get(o.assetId);
      if (asset?.kind !== 'symbol' || visited.has(asset.id)) continue;
      const child = clock.map((t) => instanceChildTime(o, t, asset));
      const id = `${path}${o.id}`;
      for (const clip of asset.audioClips ?? []) {
        for (const t of forwardCrossings(times, clock, child, clip.startTime, o, asset)) {
          out.push({ ...clip, id: `${id}:${clip.id}@${round(t)}`, startTime: t });
        }
      }
      const nextVisited = new Set(visited).add(asset.id);
      walk(asset.objects, child, `${id}/`, nextVisited);
    }
  };

  for (const span of resolveTimeline(project)) {
    const local = times.map((t) => (t >= span.start && t < span.end ? t - span.start : t < span.start ? -1 : Infinity));
    walk(span.scene.objects, local, project.scenes ? `${span.scene.id}/` : '', new Set());
  }
  return out;
}

const round = (t: number) => Math.round(t * 1e6) / 1e6;

/** Master times where `child` (an instance's clock, sampled at `times`) passes `s` going forward.
 *  `parent` is the enclosing clock: outside its scene (-1 / Infinity) nothing plays. */
function forwardCrossings(
  times: number[],
  parent: number[],
  child: number[],
  s: number,
  o: SceneObject,
  asset: SymbolAsset,
): number[] {
  const hits: number[] = [];
  const pingPong = !!o.symbolTime?.pingPong && !o.symbolTimeTrack?.length;
  let moving = false; // was the clock advancing over the previous interval?
  for (let i = 1; i < times.length; i++) {
    const pa = parent[i - 1];
    const pb = parent[i];
    if (!Number.isFinite(pa) || !Number.isFinite(pb) || pa < 0 || pb < 0) {
      moving = false;
      continue;
    }
    const a = child[i - 1];
    const b = child[i];
    const ta = times[i - 1];
    const tb = times[i];
    if (b > a) {
      // A sound at the clock's resting value plays as the clock starts moving from it.
      if (s === a && !moving) hits.push(ta);
      else if (s > a && s <= b) hits.push(ta + ((s - a) / (b - a)) * (tb - ta));
      moving = true;
    } else if (b < a && !pingPong && !o.symbolTimeTrack?.length) {
      // A wrap (looping instance): the clock ran from `a` to the end, then from 0 to `b`.
      const dur = Math.max(a, symbolEffectiveDuration(asset));
      const span = dur - a + b;
      if (s > a && s <= dur) hits.push(ta + ((s - a) / Math.max(span, 1e-9)) * (tb - ta));
      else if (s >= 0 && s <= b) hits.push(ta + ((dur - a + s) / Math.max(span, 1e-9)) * (tb - ta));
      moving = true;
    } else {
      moving = b !== a && moving;
    }
  }
  return hits;
}
