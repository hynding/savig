// Browser texture atlas export (roadmap 20): each chosen symbol is rendered on its own (an
// isolated project from services/textureAtlas, through the shared frame source) with a
// transparent background, then trimmed, deduplicated and packed by `buildTextureAtlas`. Saves a
// zip of `<name>.png` + `<name>.json`. Works on a project SNAPSHOT; cancel resolves null.
import type { Project } from '@savig/engine';
import { symbolAnimationBox } from '@savig/interaction';
import { buildTextureAtlas, planTextureAtlas, spriteSheetStem, zipTextureAtlas, type TextureAtlasOptions, type TextureAtlasPlan, type TextureAtlasResult } from '@savig/services';
import type { RgbaImage } from '@savig/services';
import { createFrameSource, type FrameSource } from './frameSource';
import { rasterizeSvgFrameRgba } from './gifExport';

export interface TextureAtlasExportResult extends TextureAtlasResult {
  bytes: Uint8Array;
  filename: string;
  mime: 'application/zip';
}

export interface TextureAtlasExportDeps {
  makeFrameSource: (project: Project) => FrameSource;
  rasterizeRgba: (svg: string, width: number, height: number, background: string) => Promise<RgbaImage>;
}

/** The plan for `opts` (throws with a readable message when it can't be made). */
export function textureAtlasPlan(project: Project, opts: TextureAtlasOptions): TextureAtlasPlan {
  return planTextureAtlas(project, opts, (symbol, times) => symbolAnimationBox(symbol, project.assets, times));
}

export async function exportTextureAtlas(
  project: Project,
  opts: TextureAtlasOptions,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  deps: Partial<TextureAtlasExportDeps> = {},
): Promise<TextureAtlasExportResult | null> {
  const makeFrameSource = deps.makeFrameSource ?? createFrameSource;
  const rasterize = deps.rasterizeRgba ?? rasterizeSvgFrameRgba;
  const plan = textureAtlasPlan(project, opts);
  const frames: RgbaImage[][] = [];
  let done = 0;
  onProgress(0);
  for (const clip of plan.clips) {
    const src = makeFrameSource(clip.project);
    const list: RgbaImage[] = [];
    for (const t of clip.times) {
      if (signal.aborted) return null;
      list.push(await rasterize(src.frameSvg(t), clip.width, clip.height, 'transparent'));
      onProgress((++done / plan.frameCount) * 0.9);
    }
    frames.push(list);
  }
  if (signal.aborted) return null;
  const name = project.meta.name;
  const result = buildTextureAtlas(plan, frames, name);
  onProgress(1);
  return { ...result, bytes: zipTextureAtlas(result, name), filename: `${spriteSheetStem(name)}-atlas.zip`, mime: 'application/zip' };
}
