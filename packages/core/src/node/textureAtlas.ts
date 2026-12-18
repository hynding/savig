/** Texture atlas rendering for agents (roadmap 20): the same plan and packer as the editor
 *  (`@savig/services` export/textureAtlas), with each frame rasterized by resvg on a transparent
 *  background. Symbols are named by id or by library name. */
import type { Project } from '@savig/engine';
import { symbolAnimationBox } from '@savig/interaction';
import { buildTextureAtlas, planTextureAtlas, zipTextureAtlas, type TextureAtlasOptions, type TextureAtlasPlan, type TextureAtlasResult } from '@savig/services';
import { renderFrameRgba } from './render';

export interface TextureAtlasRenderOpts extends Omit<TextureAtlasOptions, 'symbolIds'> {
  /** Symbols to include, by id or library name (case ignored); absent or empty = every symbol. */
  symbols?: string[];
}

export interface TextureAtlasRender extends TextureAtlasResult {
  plan: TextureAtlasPlan;
  /** `<name>.png` + `<name>.json` zipped, ready to save. */
  zip(): Uint8Array;
}

/** Resolve symbol ids or names to ids; throws naming the first one that matches nothing. */
export function resolveAtlasSymbols(project: Project, refs: readonly string[] | undefined): string[] | undefined {
  if (!refs?.length) return undefined;
  const symbols = project.assets.filter((a) => a.kind === 'symbol');
  return refs.map((ref) => {
    const hit = symbols.find((s) => s.id === ref) ?? symbols.find((s) => s.name.toLowerCase() === ref.toLowerCase());
    if (!hit) throw new Error(`savig/core: no library symbol with id or name "${ref}"`);
    return hit.id;
  });
}

/** Render a texture atlas of the project's symbols. Throws (before rendering) on unknown symbols,
 *  too many frames or an oversize frame, and after rendering when the frames don't fit. */
export function renderTextureAtlas(project: Project, opts: TextureAtlasRenderOpts = {}): TextureAtlasRender {
  const { symbols, ...rest } = opts;
  const plan = planTextureAtlas(project, { ...rest, symbolIds: resolveAtlasSymbols(project, symbols) }, (symbol, times) => symbolAnimationBox(symbol, project.assets, times));
  const frames = plan.clips.map((clip) => clip.times.map((t) => renderFrameRgba(clip.project, t, { width: clip.width, background: 'transparent' })));
  const name = project.meta.name;
  const result = buildTextureAtlas(plan, frames, name);
  return { ...result, plan, zip: () => zipTextureAtlas(result, name) };
}
