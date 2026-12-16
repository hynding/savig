// Sound sync, symbol sounds and button sounds for agents (roadmap 19, spec
// 2026-12-16-sound-sync). Pure builders; `validateProject` reports bad values.
import { newId } from '@savig/engine';
import type { AudioClip, ButtonState, Project, SoundSync, SymbolAsset } from '@savig/engine';

export interface SoundOpts {
  /** 'stream' (or null) clears it. */
  sync?: SoundSync | null;
  /** Plays back to back; 1 (or null) clears it. */
  repeat?: number | null;
  /** Repeat to the timeline's end; false clears it. */
  loop?: boolean;
}

/** Apply sync / repeat / loop to one clip object. */
export function withSound(clip: AudioClip, opts: SoundOpts): AudioClip {
  const next: AudioClip = { ...clip };
  if (opts.sync !== undefined) {
    if (opts.sync === null || opts.sync === 'stream') delete next.sync;
    else next.sync = opts.sync;
  }
  if (opts.repeat !== undefined) {
    if (opts.repeat === null || opts.repeat <= 1) delete next.repeat;
    else next.repeat = opts.repeat;
  }
  if (opts.loop !== undefined) {
    if (opts.loop) next.loop = true;
    else delete next.loop;
  }
  return next;
}

const symbolOf = (project: Project, symbolId: string): SymbolAsset => {
  const sym = project.assets.find((a) => a.id === symbolId);
  if (!sym || sym.kind !== 'symbol') throw new Error(`savig/core: no symbol with id "${symbolId}"`);
  return sym;
};

const putSymbol = (project: Project, sym: SymbolAsset): Project => ({
  ...project,
  assets: project.assets.map((a) => (a.id === sym.id ? sym : a)),
});

/** Set a clip's sync, repeat count or loop. Finds the clip on the main timeline or inside any
 *  symbol. */
export function setClipSound(project: Project, clipId: string, opts: SoundOpts): Project {
  if (project.audioClips.some((c) => c.id === clipId)) {
    return { ...project, audioClips: project.audioClips.map((c) => (c.id === clipId ? withSound(c, opts) : c)) };
  }
  const sym = project.assets.find((a): a is SymbolAsset => a.kind === 'symbol' && !!a.audioClips?.some((c) => c.id === clipId));
  if (!sym) throw new Error(`savig/core: no audio clip with id "${clipId}"`);
  return putSymbol(project, { ...sym, audioClips: sym.audioClips!.map((c) => (c.id === clipId ? withSound(c, opts) : c)) });
}

/** Put a sound on a symbol's own timeline: every instance plays it as its clock reaches `at`,
 *  each loop. `outPoint` defaults to the asset's duration. */
export function addSymbolSound(
  project: Project,
  symbolId: string,
  opts: SoundOpts & { assetId: string; at?: number; inPoint?: number; outPoint?: number; volume?: number; trackId?: string; id?: string },
): { project: Project; id: string } {
  const sym = symbolOf(project, symbolId);
  const asset = project.assets.find((a) => a.id === opts.assetId);
  const id = opts.id ?? newId();
  const base: AudioClip = {
    id,
    assetId: opts.assetId,
    startTime: opts.at ?? 0,
    inPoint: opts.inPoint ?? 0,
    outPoint: opts.outPoint ?? (asset?.kind === 'audio' ? asset.duration ?? 0 : 0),
    volume: opts.volume ?? 1,
    ...(opts.trackId !== undefined ? { trackId: opts.trackId } : {}),
  };
  const clip = withSound(base, opts);
  return { project: putSymbol(project, { ...sym, audioClips: [...(sym.audioClips ?? []), clip] }), id };
}

/** Remove a sound from a symbol's timeline. */
export function removeSymbolSound(project: Project, symbolId: string, clipId: string): Project {
  const sym = symbolOf(project, symbolId);
  if (!sym.audioClips?.some((c) => c.id === clipId)) throw new Error(`savig/core: symbol "${symbolId}" has no sound "${clipId}"`);
  const next: SymbolAsset = { ...sym, audioClips: sym.audioClips.filter((c) => c.id !== clipId) };
  if (next.audioClips!.length === 0) delete next.audioClips;
  return putSymbol(project, next);
}

/** The sound a button symbol's instances play as they enter `state` (null clears it). */
export function setButtonSound(project: Project, symbolId: string, state: ButtonState, assetId: string | null): Project {
  const sym = symbolOf(project, symbolId);
  const sounds = { ...(sym.buttonSounds ?? {}) };
  if (assetId === null) delete sounds[state];
  else sounds[state] = assetId;
  const next: SymbolAsset = { ...sym, buttonSounds: sounds };
  if (Object.keys(sounds).length === 0) delete next.buttonSounds;
  return putSymbol(project, next);
}
