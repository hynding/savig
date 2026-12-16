# Convert tween to frame-by-frame: editor slice (roadmap 18, 1/5)

Spec: `specs/2026-12-16-tween-to-frames-design.md`.

1. Engine `frameByFrame.ts`: `tweenToFramesBlocker`, `freezeObjectAt`, `convertTweenToFrames`;
   tests compare each drawing with `sampleObject` of the tween on its frame (transform, geometry,
   morph path, colour, filters, symbol inner frame, wiggle), on twos, placement, refusals, cap.
2. Store `convertTweenToFrames(every)` in `frameLayerSlice`; store test for undo, twos, refusal.
3. ui-core predicate `canConvertTweenToFrames`; commands `anim.convertTweenToFrames` and
   `anim.convertTweenToFramesTwos`.
4. E2E `tween-to-frames.spec.ts`: key a rectangle's x, run the command, one drawing visible per
   frame, stepping swaps it, undo restores the tween.
