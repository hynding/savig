import type { Asset, Project, ProjectMeta, Scene, SceneObject, SymbolAsset } from '@savig/engine';
import { renderSvgDocument } from '@savig/services/export/renderDocument';
import { sceneContentAABB } from '@savig/interaction';

/** SVG markup for a scene's thumbnail at t=0, framed to the project artboard. The scene renders
 *  through the single-scene renderer (scene-view: objects swapped, no nested scenes).
 *  data-savig-object is stripped: thumbnails are display-only and the attribute would collide with
 *  bare [data-savig-object] selectors in tests (Stage and SceneStrip share the same DOM). */
export function sceneThumbnailSvg(scene: Scene, assets: Asset[], meta: ProjectMeta): string {
  const project: Project = { meta, assets, objects: scene.objects, audioClips: [], camera: scene.camera };
  return renderSvgDocument(project, { viewBox: `0 0 ${meta.width} ${meta.height}` })
    .replace(/ data-savig-object="[^"]*"/g, '');
}

// The SVG string for a symbol's content thumbnail, framed to its content bounds at t=0, or null when
// the symbol has no drawable content (the caller renders a placeholder). Reuses renderSvgDocument so
// the thumbnail matches preview/export; a NEW consumer that never affects the export bundle. (47d)
export function symbolThumbnailSvg(symbol: SymbolAsset, assets: Asset[], meta: ProjectMeta): string | null {
  const box = sceneContentAABB(symbol.objects, assets, 0);
  if (!box) return null;
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  if (w <= 0 || h <= 0) return null;
  const project: Project = { meta, assets, objects: symbol.objects, audioClips: [] };
  // Strip data-savig-object: prevents collision with bare [data-savig-object] selectors in tests.
  return renderSvgDocument(project, { viewBox: `${box.minX} ${box.minY} ${w} ${h}` })
    .replace(/ data-savig-object="[^"]*"/g, '');
}

/** A data-URI for an SVG string, for use as an <img src>. Rendering thumbnails as <img> (instead of
 *  inlining the markup via dangerouslySetInnerHTML) keeps their ids (gradient defs, clip paths, etc.)
 *  out of the live document entirely — no collision with the Stage's own ids, and no injected-markup
 *  execution risk (defense-in-depth atop the escaping in renderSvgDocument). */
export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** SVG markup for one frame-by-frame key's drawing (roadmap 19 timeline thumbnails): the layer's
 *  children filed under `keyId` and everything inside them, framed to their bounds. Null when the
 *  key holds nothing drawable. */
export function frameKeyThumbnailSvg(layerId: string, keyId: string, objects: SceneObject[], assets: Asset[], meta: ProjectMeta): string | null {
  const keep = new Set(objects.filter((o) => o.parentId === layerId && o.frameKeyId === keyId).map((o) => o.id));
  if (!keep.size) return null;
  for (let grew = true; grew; ) {
    grew = false;
    for (const o of objects) {
      if (o.parentId && keep.has(o.parentId) && !keep.has(o.id)) {
        keep.add(o.id);
        grew = true;
      }
    }
  }
  const picked = objects
    .filter((o) => keep.has(o.id))
    .map((o) => {
      if (o.parentId !== layerId) return o;
      const top = { ...o };
      delete top.parentId;
      delete top.frameKeyId;
      return top;
    });
  return symbolThumbnailSvg({ id: `thumb-${keyId}`, kind: 'symbol', name: '', objects: picked } as SymbolAsset, assets, meta);
}
