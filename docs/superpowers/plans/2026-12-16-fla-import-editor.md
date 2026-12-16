# Plan: .fla import tweens, bitmaps, masks, scenes and editor (roadmap 18, 17/18)

Spec: `specs/2026-12-16-fla-import-design.md` (Mapping 17/18).

1. `xfl/tween.ts`: classic eases, custom eases, instance tweens (transform, rotation direction,
   colour in style space), group tweens, motion guides; tests.
2. `xfl/bitmaps.ts`: library originals, `bin/*.dat` (JPEG, lossless), header sizes; tests.
3. `importXfl.ts`: masks (`isMask` / `maskedBy`, masked layers beside their mask), scenes,
   bitmap instances and fills, guide paths.
4. `persistence/openFile.ts` `kind: 'animate'`; `fileOps` Open accepts `.fla`; Stage drop.
5. e2e `fla-import.spec.ts` with the self-authored fixture `e2e/fixtures/tween.fla`.
6. Compare corpus renders against reference images at their frames.
