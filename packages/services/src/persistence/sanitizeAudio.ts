import type { Asset, AudioAsset, AudioClip, AudioTrack, Project, SymbolAsset } from '@savig/engine';

/** Global constraints (multitrack audio spec): clamp/strip malformed mixer state so a hand-edited
 *  or foreign-tool-produced .savig / embedded-SVG payload can never push out-of-range (or
 *  wrong-typed / non-finite) values into WebAudio (gain/pan/frequency AudioParam assignment
 *  THROWS on NaN/Infinity/non-numbers, killing playback) or the editor UI. Pure; returns the
 *  ORIGINAL `project` reference when nothing needed fixing (parity guard for legacy projects with
 *  no audioTracks — sanitizeAudioModel must be a no-op byte-for-byte, not just deep-equal).
 *
 *  Only `audioTracks` is new in v6 and dropped wholesale if malformed (absent is always safe —
 *  every consumer reads it as `tracks ?? []`). `audioClips`/`assets` predate this feature; if
 *  either isn't an array this module leaves it completely untouched rather than inventing new
 *  coercion — a broken clips/assets array is beyond the audio sanitizer's charter, and the
 *  contract is "never throw", not "always produce a valid shape". */
export function sanitizeAudioModel(project: Project): Project {
  const tracks = project.audioTracks;
  const tracksIsArray = Array.isArray(tracks);
  const dropTracksField = tracks !== undefined && !tracksIsArray;
  const sanitizedTracks = tracksIsArray ? sanitizeTracks(tracks) : tracks;

  const clips = project.audioClips;
  const clipsIsArray = Array.isArray(clips);
  const sanitizedClips = clipsIsArray ? sanitizeClips(clips) : clips;

  const assets = project.assets;
  const assetsIsArray = Array.isArray(assets);
  const sanitizedAssets = assetsIsArray ? sanitizeAssets(assets) : assets;

  const tracksChanged = dropTracksField || sanitizedTracks !== tracks;
  const clipsChanged = clipsIsArray && sanitizedClips !== clips;
  const assetsChanged = assetsIsArray && sanitizedAssets !== assets;

  if (!tracksChanged && !clipsChanged && !assetsChanged) {
    return project;
  }

  const next: Project = { ...project };
  if (clipsChanged) next.audioClips = sanitizedClips as AudioClip[];
  if (assetsChanged) next.assets = sanitizedAssets as Asset[];
  if (dropTracksField) {
    delete next.audioTracks;
  } else if (tracksIsArray && sanitizedTracks !== tracks) {
    next.audioTracks = sanitizedTracks;
  }
  return next;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isMalformedTrackEntry(raw: unknown): boolean {
  return typeof raw !== 'object' || raw === null || Array.isArray(raw) || typeof (raw as { id?: unknown }).id !== 'string';
}

function sanitizeTracks(tracks: AudioTrack[]): AudioTrack[] {
  let changed = false;
  const result: AudioTrack[] = [];
  for (const raw of tracks) {
    if (isMalformedTrackEntry(raw)) {
      changed = true;
      continue;
    }
    const sanitized = sanitizeTrack(raw);
    if (sanitized !== raw) changed = true;
    result.push(sanitized);
  }
  return changed ? result : tracks;
}

function sanitizeTrack(track: AudioTrack): AudioTrack {
  let changed = false;
  const out: AudioTrack = { ...track };

  if (typeof out.name === 'string' && out.name.length > 120) {
    out.name = out.name.slice(0, 120);
    changed = true;
  }

  // Non-finite/wrong-typed gain can't be clamped (NaN/strings have no min/max) — replace with
  // the default-track gain rather than let it reach an AudioParam and throw.
  if (!isFiniteNumber(out.gain)) {
    out.gain = 1;
    changed = true;
  } else {
    const g = clamp(out.gain, 0, 1);
    if (g !== out.gain) {
      out.gain = g;
      changed = true;
    }
  }

  if (out.pan !== undefined) {
    if (!isFiniteNumber(out.pan)) {
      // Non-finite/wrong-typed pan: drop the field entirely (absent = 0/center), same reasoning
      // as gain but pan is optional so "absent" is itself a valid, meaningful default.
      delete out.pan;
      changed = true;
    } else {
      const p = clamp(out.pan, -1, 1);
      if (p !== out.pan) {
        out.pan = p;
        changed = true;
      }
    }
  }

  if (typeof out.muted !== 'boolean') {
    out.muted = false;
    changed = true;
  }
  if (typeof out.solo !== 'boolean') {
    out.solo = false;
    changed = true;
  }

  if (out.filter !== undefined) {
    const filter = out.filter as unknown;
    const kindOk =
      typeof filter === 'object' &&
      filter !== null &&
      ((filter as { kind?: unknown }).kind === 'lowpass' || (filter as { kind?: unknown }).kind === 'highpass');
    if (!kindOk) {
      delete out.filter;
      changed = true;
    } else if (!isFiniteNumber((filter as { frequency?: unknown }).frequency)) {
      // Non-finite/wrong-typed frequency can't be clamped either — strip the whole filter field,
      // same treatment as an unknown kind (a filter with no usable frequency is not a bypass).
      delete out.filter;
      changed = true;
    } else {
      const f = clamp(out.filter.frequency, 10, 24000);
      if (f !== out.filter.frequency) {
        out.filter = { ...out.filter, frequency: f };
        changed = true;
      }
    }
  }

  return changed ? out : track;
}

function sanitizeClips(clips: AudioClip[]): AudioClip[] {
  let changed = false;
  const result = clips.map((clip) => {
    const sanitized = sanitizeClip(clip);
    if (sanitized !== clip) changed = true;
    return sanitized;
  });
  return changed ? result : clips;
}

function sanitizeClip(clip: AudioClip): AudioClip {
  let changed = false;
  const out: AudioClip = { ...clip };

  if (out.trackId !== undefined && typeof out.trackId !== 'string') {
    delete out.trackId;
    changed = true;
  }

  if (out.fadeIn !== undefined && !(isFiniteNumber(out.fadeIn) && out.fadeIn >= 0)) {
    delete out.fadeIn;
    changed = true;
  }

  if (out.fadeOut !== undefined && !(isFiniteNumber(out.fadeOut) && out.fadeOut >= 0)) {
    delete out.fadeOut;
    changed = true;
  }

  // Sound sync, repeats and loops (roadmap 19): unknown values go, absent is the old behaviour.
  if (out.sync !== undefined && !SYNCS.has(out.sync)) {
    delete out.sync;
    changed = true;
  }
  if (out.repeat !== undefined) {
    const r = out.repeat as unknown;
    if (!(isFiniteNumber(r) && Number.isInteger(r) && r >= 2)) {
      delete out.repeat;
      changed = true;
    } else if (r > MAX_REPEAT) {
      out.repeat = MAX_REPEAT;
      changed = true;
    }
  }
  if (out.loop !== undefined && out.loop !== true) {
    delete out.loop;
    changed = true;
  }

  return changed ? out : clip;
}

const SYNCS = new Set<unknown>(['event', 'start', 'stop', 'stream']);
/** Plays per clip: more than any timeline needs, few enough that expansion stays small. */
const MAX_REPEAT = 1000;

/** A symbol's own sounds (roadmap 19): entries that are not clips go; the rest are sanitized like
 *  timeline clips. These are new, so unlike `audioClips` they are checked field by field. */
function sanitizeSymbolClips(raw: unknown): AudioClip[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ok = (c: unknown): c is AudioClip => {
    if (typeof c !== 'object' || c === null || Array.isArray(c)) return false;
    const x = c as Record<string, unknown>;
    return (
      typeof x.id === 'string' && typeof x.assetId === 'string' &&
      isFiniteNumber(x.startTime) && x.startTime >= 0 && isFiniteNumber(x.inPoint) && x.inPoint >= 0 &&
      isFiniteNumber(x.outPoint) && x.outPoint >= x.inPoint && isFiniteNumber(x.volume)
    );
  };
  const kept = raw.filter(ok);
  const cleaned = sanitizeClips(kept).map((c) => {
    const v = clamp(c.volume, 0, 1);
    return v === c.volume ? c : { ...c, volume: v };
  });
  const same = kept.length === raw.length && cleaned.every((c, i) => c === kept[i]);
  return same ? (raw as AudioClip[]) : cleaned;
}

/** Button sounds (roadmap 19): only up / over / down keys holding a string asset id. */
function sanitizeButtonSounds(raw: unknown): SymbolAsset['buttonSounds'] | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>);
  const kept = entries.filter(([k, v]) => (k === 'up' || k === 'over' || k === 'down') && typeof v === 'string' && v.length > 0);
  if (kept.length === entries.length) return raw as SymbolAsset['buttonSounds'];
  if (kept.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of kept) out[k] = v as string;
  return out as SymbolAsset['buttonSounds'];
}

function sanitizeAssets(assets: Asset[]): Asset[] {
  let changed = false;
  const result = assets.map((asset) => {
    const sanitized = sanitizeAsset(asset);
    if (sanitized !== asset) changed = true;
    return sanitized;
  });
  return changed ? result : assets;
}

function sanitizeAsset(asset: Asset): Asset {
  if (asset.kind === 'symbol') {
    let out = asset;
    if (asset.audioClips !== undefined) {
      const clips = sanitizeSymbolClips(asset.audioClips);
      if (clips !== asset.audioClips) {
        out = { ...out };
        if (clips && clips.length) out.audioClips = clips;
        else delete out.audioClips;
      }
    }
    if (asset.buttonSounds !== undefined) {
      const sounds = sanitizeButtonSounds(asset.buttonSounds);
      if (sounds !== asset.buttonSounds) {
        out = { ...out };
        if (sounds) out.buttonSounds = sounds;
        else delete out.buttonSounds;
      }
    }
    return out;
  }
  if (asset.kind !== 'audio') return asset;
  const audio = asset as AudioAsset;
  if (audio.duration === undefined || (isFiniteNumber(audio.duration) && audio.duration >= 0)) {
    return asset;
  }
  const out = { ...audio };
  delete out.duration;
  return out;
}
