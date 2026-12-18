# Art and pattern brushes, editor and renderers (roadmap 20, PR 11/15)

Spec: `specs/2026-12-17-art-pattern-brushes-design.md`.

1. Model `VectorStyle.strokeBrush` / `StrokeBrush`; FORMAT 13.19.0, migrate step, `sanitizeStrokeBrush`.
2. Engine `geom/artBrush.ts` (`brushSource`, `brushStrokeDs`, `brushStrokeSvg`) and
   `geom/strokeBrushApply.ts` (`applyStrokeBrush`, sharing `convertToStyledPath` with width profiles).
3. Renderers: `renderShapeToSvg` brush param, `renderDocument`, runtime `brushD`, SMIL, CSS,
   Lottie warning, Stage.
4. Store `setStrokeBrush`; Inspector VM `strokeBrush` + intent; Inspector rows.
5. Tests: engine, exporters + sanitizer, runtime, store, e2e `art-brush.spec.ts`.
