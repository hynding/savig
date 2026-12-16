// Captions for agents (roadmap 19, spec 2026-12-16-captions-design): the same `Project.captions`
// the editor's File › Import Captions writes. Fail loud on bad input.
import { newId, parseCaptions, type CaptionTrack, type Project } from '@savig/engine';

export interface AddCaptionsOptions {
  label?: string;
  /** BCP 47 language tag, e.g. "en". */
  lang?: string;
  /** Make it the track the player and video use. */
  default?: boolean;
  id?: string;
}

/** Add a caption track from SRT or WebVTT text (times on the movie's master timeline). */
export function addCaptions(project: Project, text: string, opts: AddCaptionsOptions = {}): { project: Project; trackId: string } {
  const cues = parseCaptions(text);
  if (opts.lang !== undefined && !/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(opts.lang)) throw new Error(`savig/core: "${opts.lang}" is not a language tag like "en" or "pt-BR"`);
  const id = opts.id ?? `captions-${newId()}`;
  if (project.captions?.some((t) => t.id === id)) throw new Error(`savig/core: a caption track "${id}" already exists`);
  const track: CaptionTrack = { id, label: opts.label?.trim() || `Captions ${(project.captions?.length ?? 0) + 1}`, cues };
  if (opts.lang) track.lang = opts.lang;
  const others = (project.captions ?? []).map((t) => {
    if (!opts.default || !t.default) return t;
    const copy = { ...t };
    delete copy.default;
    return copy;
  });
  if (opts.default) track.default = true;
  return { project: { ...project, captions: [...others, track] }, trackId: id };
}

/** Remove one caption track, or all of them when `trackId` is left out. */
export function removeCaptions(project: Project, trackId?: string): Project {
  if (trackId !== undefined && !project.captions?.some((t) => t.id === trackId)) throw new Error(`savig/core: no caption track "${trackId}"`);
  const rest = trackId === undefined ? [] : (project.captions ?? []).filter((t) => t.id !== trackId);
  const out = { ...project };
  if (rest.length) out.captions = rest;
  else delete out.captions;
  return out;
}
