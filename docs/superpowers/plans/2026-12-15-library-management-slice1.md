# Library management, slice 1 (roadmap 17, 15/17)

Spec: `specs/2026-12-15-library-management-design.md`.

1. engine `library.ts` + tests; `ImageAsset.smoothing`, FORMAT 13.6.0, migration step,
   `sanitizeImages`, version strings in tests; `pnpm build:schema`, `pnpm build:runtime`.
2. services `defineSymbol` pixelated attribute, Lottie warning; core/node resvg mapping + raster test.
3. store `librarySlice.ts` + tests.
4. ui-core `assetPanel` uses / unused / `libraryView` + tests; inspector `bitmapSwapTargets`.
5. React Library panel tools, `LibraryPreview`, Inspector rows; `e2e/library-management.spec.ts`.
