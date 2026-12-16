# Bitmap fills, slice 1 (Roadmap 18, 6/18)

Spec: `specs/2026-12-16-bitmap-fills-design.md`.

1. `BitmapFill` type, engine `bitmapFill.ts` (validate, resolve, pattern markup, set/clear) + tests.
2. Library: bitmap fills count as uses; closure/import carry and remap the picture.
3. renderDocument pattern def; runtime suppresses fill tracks; Lottie warning; `pnpm build:runtime`.
4. Format 13.8.0: migration step, `sanitizeBitmapFills` + tests, version strings, `pnpm build:schema`.
5. Store `bitmapFillSlice`; Inspector "bitmap" paint + editor; Stage `BitmapPatternEl`.
6. Tests: Node raster (resvg), cross-renderer, store; e2e `bitmap-fill.spec.ts`.
