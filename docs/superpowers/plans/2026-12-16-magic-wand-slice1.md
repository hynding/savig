# Magic Wand, slice 1 (Roadmap 18, 7/18)

Spec: `specs/2026-12-16-magic-wand-design.md`.

1. engine `wandRegion` (flood fill + shared tracer) + tests.
2. engine `magicWand.ts` (Stage point → picture pixel, cutout object) + tests.
3. store `magicWandSlice`, `lassoMode: 'wand'`, wand options + tests.
4. React: Lasso options (Wand, Tolerance, Contiguous, Fill), `useLassoTool` wand click; e2e `magic-wand.spec.ts`.
