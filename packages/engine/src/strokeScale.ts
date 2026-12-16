/** Stroke scale modes (roadmap 19, spec 2026-12-16-stroke-scale-design), like Animate's stroke
 *  "Scale" option: how a stroke's thickness follows the object's scale.
 *  - absent ("normal"): the stroke scales with the object, as SVG draws it (parity).
 *  - 'none': the stroke keeps its width however the object (and the groups and symbol instances
 *    around it) is scaled.
 *  - 'horizontal' / 'vertical': the stroke follows only the horizontal / vertical scale.
 *  - 'hairline': always 1 Stage pixel, whatever the width and scale.
 *  Every renderer draws it the same way: the stroke-width attribute is divided by the object's
 *  own world scale (its transform chain, not the camera or the editor's zoom), recomputed each
 *  frame as the scale animates. */
import type { VectorStyle } from './types';
import { parseTransformList } from './geom/svg/flattenSvg';

export type StrokeScaleMode = 'none' | 'horizontal' | 'vertical' | 'hairline';
export const STROKE_SCALE_MODES: readonly StrokeScaleMode[] = ['none', 'horizontal', 'vertical', 'hairline'];

/** The stroke-width attribute that draws `style`'s stroke as its scale mode asks, under the SVG
 *  `transform` (the object's own chain). Undefined when the mode is normal (absent) or there is
 *  no stroke, so callers keep the plain width (parity). */
export function scaledStrokeWidth(style: VectorStyle, transform: string): number | undefined {
  const mode = style.strokeScale;
  if (!mode || style.stroke === 'none' || !(style.strokeWidth > 0 || mode === 'hairline')) return undefined;
  const [a, b, c, d] = parseTransformList(transform);
  const det = Math.abs(a * d - b * c);
  // SVG thickens a stroke by about the square root of the area scale; undo that, then apply what
  // the mode keeps. A degenerate (zero) scale draws nothing anyway.
  const s = Math.sqrt(det);
  if (!(s > 1e-9)) return undefined;
  const width = mode === 'hairline' ? 1 : style.strokeWidth;
  const keep = mode === 'horizontal' ? Math.hypot(a, b) : mode === 'vertical' ? Math.hypot(c, d) : 1;
  return (width * keep) / s;
}
