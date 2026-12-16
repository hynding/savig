# Plan: loop playback range and frame thumbnails (roadmap 19, 11/17)

1. store `slices/playRangeSlice.ts`: `playRange` (DOCUMENT_KEYS), `setPlayRange`,
   `setPlayRangeFrames`, persistent `frameThumbnails` + `toggleFrameThumbnails`.
2. ui-core playback controller: `playRangeSeconds`, `wrapIntoRange`; play starts inside the range;
   the wall clock and audio clock wrap. Timeline VM `playRange` / `frameThumbnails` + intents;
   commands `view.playRange`, `view.frameThumbnails`.
3. React Timeline: Range toggle, frame fields, `PlayRangeBand` on the ruler; Thumbs toggle;
   FrameStrip `FrameThumbs` via `frameKeyThumbnailSvg`.
4. Tests: `store.playRange.test.ts`, playback controller test, `thumbnailSvg.test.ts`, e2e
   `play-range.spec.ts`.
