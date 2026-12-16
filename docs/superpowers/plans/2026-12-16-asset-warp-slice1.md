# Asset Warp, slice 1 (Roadmap 18, 9/18)

Spec: `specs/2026-12-16-asset-warp-design.md`.

1. Types `PinWarp`/`WarpPin`; engine `pinWarp.ts` (MLS rigid map, `warpedPath`, add/move/remove) + tests.
2. Renderers: runtime frame, renderDocument, Lottie; `pnpm build:runtime`; cross-renderer test.
3. Format 13.9.0: migration step, `sanitizePinWarp` + test, version strings, `pnpm build:schema`.
4. Store `pinWarpSlice`; warpMode 'pins'; Inspector button + palette command; Stage `PinWarpOverlay`.
5. e2e `asset-warp.spec.ts`.
