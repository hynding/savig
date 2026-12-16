// Bitmap fills (roadmap 18, spec 2026-12-16-bitmap-fills-design): a malformed fill, or one whose
// picture is not an image in the file, is dropped (the shape paints its plain fill). Numbers
// equal to the defaults are dropped too. Absent stays absent.
import { isBitmapFill, type Asset, type BitmapFill, type Project } from '@savig/engine';

export function sanitizeBitmapFills(project: Project): Project {
  const has = (a: Asset) => a?.kind === 'vector' && !!a.style && typeof a.style === 'object' && 'fillBitmap' in a.style;
  if (!Array.isArray(project.assets) || !project.assets.some(has)) return project;
  const images = new Set(project.assets.filter((a) => a.kind === 'image').map((a) => a.id));
  const assets = project.assets.map((a): Asset => {
    if (!has(a) || a.kind !== 'vector') return a;
    const raw: unknown = a.style.fillBitmap;
    const style = { ...a.style };
    if (isBitmapFill(raw) && images.has(raw.imageId)) {
      const clean: BitmapFill = { imageId: raw.imageId };
      if (raw.x) clean.x = raw.x;
      if (raw.y) clean.y = raw.y;
      if (raw.rotation) clean.rotation = raw.rotation;
      if (raw.scale !== undefined && raw.scale !== 1) clean.scale = raw.scale;
      if (JSON.stringify(clean) === JSON.stringify(raw)) return a;
      style.fillBitmap = clean;
    } else delete style.fillBitmap;
    return { ...a, style };
  });
  return assets.every((a, i) => a === project.assets[i]) ? project : { ...project, assets };
}
