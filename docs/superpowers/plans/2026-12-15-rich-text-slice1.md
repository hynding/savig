# Rich text slice 1: model, layout and every renderer

Spec: `specs/2026-12-15-rich-text-design.md`.

1. `engine/src/types.ts`: `TextAsset` rich fields, `TextAlign`, `TextSpanStyle`, `TextStyleRange`.
2. `engine/src/richText.ts`: `isRichText`, `textStylesPerChar`, `computeTextBreaks`, `layoutText`,
   `richTextBox`, `textPieces` / `textPieceAttrs`, markup (`richTextElement`), run-measurer registry
   (`setTextRunMeasurer`, `measureTextRun`).
3. Renderers: `renderDocument` and the Stage draw `richTextElement`; `runtime/frame.ts` writes piece
   attrs for animators; `pnpm build:runtime`.
4. `interaction`: rich text bbox in `resolveObjectAnchor`; `withMeasuredBreaks`; Break Apart refuses.
5. Editor: `autoBakeTextBreaks` in `commit`; `setTextAssetFields` takes the rich fields (undefined
   removes); browser run measurer (`domTextRunWidth`) registered in `App.tsx`.
6. Node: `resvgRunWidth` in `installNodeTextMetrics`; the CLI installs Node text metrics.
7. Format 13.3.0 + migration step + `sanitizeRichText`; schema regenerated.
8. Tests: engine layout/markup, sanitizer, store bake, Node raster + SMIL/CSS/runtime pieces, e2e
   `rich-text.spec.ts`.
