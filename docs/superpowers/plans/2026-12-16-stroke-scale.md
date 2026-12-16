# Plan: stroke scale modes (roadmap 19, 8/17)

1. engine: `VectorStyle.strokeScale`, `strokeScale.ts` (`scaledStrokeWidth`, `STROKE_SCALE_MODES`).
2. services: `sanitizeStrokeScale`, migration step 13.12.0, FORMAT_VERSION 13.12.0 (and the
   format strings in tests and e2e).
3. runtime `frame.ts`: `FrameItem.strokeWidth` from computeFrame, applied by
   applyFrameToNodes; `pnpm build:runtime`.
4. renderDocument frame-0 width; SMIL / CSS animate `stroke-width`; Lottie per-frame `w`.
5. Editor: Inspector "scale" select under the stroke (normal / none / horizontal / vertical /
   hairline), ui-core intent `setStrokeScale`; Stage computes the same width for React.
6. Tests: engine `strokeScale.test.ts`, services `export/strokeScale.test.ts`,
   `sanitizeStrokeScale.test.ts`, e2e `stroke-scale.spec.ts`. Schemas regenerated.
