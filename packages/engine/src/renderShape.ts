import { fmt } from './transform';
import { pathToD, pathToDRings } from './path';
import { escapeAttr } from './svgAttr';
import { paintRef } from './gradient';
import { trimToDashAttrs } from './trim';
import { hasWidthProfile } from './geom/widthStroke';
import { widthStrokeD } from './geom/strokeOutline';
import { brushStrokeSvg, type BrushSource } from './geom/artBrush';
import type { PathData, ResolvedGeometry, StrokeBrush, TrimValues, VectorShapeType, VectorStyle } from './types';

// Resolved geometry -> SVG attributes. The SINGLE definition shared by
// renderShapeToSvg (initial/static markup) and the per-frame runtime update,
// so animated geometry previews == exports. All numbers go through fmt().
// rect/ellipse only — a path's geometry is its `d` (see pathToD), never scalar
// attrs. Excluding 'path' from the type turns any accidental path call into a
// compile error (defense against silently rendering a path as a 0-radius ellipse).
export function geometryToSvgAttrs(
  shapeType: Exclude<VectorShapeType, 'path'>,
  geometry: ResolvedGeometry,
): Record<string, string> {
  if (shapeType === 'rect') {
    const attrs: Record<string, string> = {
      x: fmt(0),
      y: fmt(0),
      width: fmt(Math.max(0, geometry.width ?? 0)),
      height: fmt(Math.max(0, geometry.height ?? 0)),
    };
    if (geometry.cornerRadius !== undefined) {
      const r = fmt(Math.max(0, geometry.cornerRadius));
      attrs.rx = r;
      attrs.ry = r;
    }
    return attrs;
  }
  const rx = Math.max(0, geometry.radiusX ?? 0);
  const ry = Math.max(0, geometry.radiusY ?? 0);
  return { cx: fmt(rx), cy: fmt(ry), rx: fmt(rx), ry: fmt(ry) };
}

function styleToSvgAttrs(
  style: VectorStyle,
  idScope?: string,
  gradientPaint?: { fill?: boolean; stroke?: boolean },
  dashOffset?: number,
  trim?: TrimValues,
): Record<string, string> {
  const fillGrad = !!style.fillGradient || !!gradientPaint?.fill;
  const strokeGrad = !!style.strokeGradient || !!gradientPaint?.stroke;
  const fill = fillGrad && idScope ? paintRef(`savig-grad-${idScope}-fill`) : style.fill;
  const stroke = strokeGrad && idScope ? paintRef(`savig-grad-${idScope}-stroke`) : style.stroke;
  const attrs: Record<string, string> = {
    fill,
    stroke,
    'stroke-width': fmt(style.strokeWidth),
  };
  if (style.strokeLinecap !== undefined) attrs['stroke-linecap'] = style.strokeLinecap;
  if (style.strokeLinejoin !== undefined) attrs['stroke-linejoin'] = style.strokeLinejoin;
  if (style.strokeDasharray && style.strokeDasharray.length > 0) {
    // pathLength-normalized: dash units are 0..1 of the path length, uniform across
    // rect/ellipse/path with no perimeter math. Only the offset animates per frame.
    attrs['stroke-dasharray'] = style.strokeDasharray.map(fmt).join(' ');
    attrs.pathLength = '1';
    attrs['stroke-dashoffset'] = fmt(dashOffset ?? style.strokeDashoffset ?? 0);
  } else if (trim) {
    // Trim path: same pathLength-normalized mechanism, window computed per frame.
    Object.assign(attrs, trimToDashAttrs(trim));
  }
  return attrs;
}

function attrString(attrs: Record<string, string>): string {
  return Object.entries(attrs)
    .map(([k, v]) => `${k}="${escapeAttr(v)}"`)
    .join(' ');
}

export function renderShapeToSvg(
  shapeType: VectorShapeType,
  geometry: ResolvedGeometry,
  style: VectorStyle,
  path?: PathData,
  idScope?: string,
  gradientPaint?: { fill?: boolean; stroke?: boolean },
  dashOffset?: number,
  compoundRings?: PathData[],
  forceEvenOdd?: boolean,
  trim?: TrimValues,
  brush?: { brush: StrokeBrush; source: BrushSource },
): string {
  if (shapeType === 'path') {
    if (!path || path.nodes.length === 0) return '';
    const hasRings = !!compoundRings && compoundRings.length > 0;
    const attrs: Record<string, string> = {
      d: hasRings ? pathToDRings(path, compoundRings) : pathToD(path),
      ...((forceEvenOdd || hasRings) ? { 'fill-rule': 'evenodd' } : {}),
      ...styleToSvgAttrs(style, idScope, gradientPaint, dashOffset, trim),
    };
    if (brush && !forceEvenOdd) {
      // Art / pattern brush (roadmap 20): the shape keeps its fill as the wrapper's first child;
      // the stroke draws as the brush drawing bent along the path, in its own colours.
      for (const k of ['stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'pathLength']) delete attrs[k];
      attrs.stroke = 'none';
      return `<path ${attrString(attrs)}/>${brushStrokeSvg(path, brush.brush, brush.source, hasRings ? compoundRings : undefined)}`;
    }
    if (hasWidthProfile(style) && !forceEvenOdd) {
      // Variable-width stroke: the shape keeps its fill (and stays the wrapper's first child, so
      // the runtime's `d`/fill updates still land on it); the stroke draws as a second, filled
      // outline path. Dash/trim attrs don't apply to an outline.
      const strokePaint = attrs.stroke;
      for (const k of ['stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'pathLength']) delete attrs[k];
      attrs.stroke = 'none';
      const width = widthStrokeD(path, style, hasRings ? compoundRings : undefined);
      return `<path ${attrString(attrs)}/><path data-savig-width="" d="${escapeAttr(width)}" fill="${escapeAttr(strokePaint)}"/>`;
    }
    return `<path ${attrString(attrs)}/>`;
  }
  const tag = shapeType === 'rect' ? 'rect' : 'ellipse';
  const attrs = { ...geometryToSvgAttrs(shapeType, geometry), ...styleToSvgAttrs(style, idScope, gradientPaint, dashOffset, trim) };
  const attrStr = Object.entries(attrs)
    .map(([k, v]) => `${k}="${escapeAttr(v)}"`)
    .join(' ');
  return `<${tag} ${attrStr}/>`;
}
