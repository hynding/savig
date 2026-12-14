# Edit Multiple Frames: plan (roadmap 16, PR 9/12)

Spec: `specs/2026-12-14-edit-multiple-frames-design.md`.

1. Engine `frameDrawingsInSpan` + test.
2. Store: `multiFrame` (transient), `setEditMultipleFrames`, `setMultiFrameRange`,
   `selectFramesInRange`; tests.
3. ui-core: timeline VM `multiFrame` + intents; commands `view.editMultipleFrames`,
   `edit.selectFramesInRange`.
4. React: `playback/multiFrame.ts` `revealMultiFrame` after `applyFrame`'s paint; Stage repaints on
   range change; Timeline Multi-frame toggle, range inputs, Select all.
5. Core `transformFrames` (render-parity test against transforming the layer) and MCP
   `transform_frames`.
6. E2E `e2e/edit-multiple-frames.spec.ts`: two keys' drawings show together, Select all + arrow
   nudge moves both, narrowing the range hides the other key again.
